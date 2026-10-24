"""
app/services/nlp_service.py
M5.1 Natural Language Threat Hunting.

A query is parsed into structured criteria (sources, users, risk band, time window,
hours, event types, size, free-text terms). Every criterion is applied to every
source it makes sense for; results from all sources are merged by time and only
then cut to the limit. When nothing matches, nothing is returned.
"""
import re
import logging
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy import text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

WORK_START, WORK_END = 9, 18
LARGE_BYTES = 5_000_000

EVENT_TYPE_WORDS: Dict[str, List[str]] = {
    "usb":       ["usb_device", "usb_file_copy"],
    "removable": ["usb_device", "usb_file_copy"],
    "device":    ["usb_device"],
    "file":      ["file_access", "file_copy", "usb_file_copy"],
    "files":     ["file_access", "file_copy", "usb_file_copy"],
    "copy":      ["file_copy", "usb_file_copy"],
    "copied":    ["file_copy", "usb_file_copy"],
    "copies":    ["file_copy", "usb_file_copy"],
    "web":       ["http_activity"],
    "http":      ["http_activity"],
    "browsing":  ["http_activity"],
    "website":   ["http_activity"],
    "upload":    ["http_activity"],
    "uploads":   ["http_activity"],
    "email":     ["email_activity"],
    "emails":    ["email_activity"],
    "mail":      ["email_activity"],
    "vpn":       ["vpn_connection"],
    "login":     ["user_logon"],
    "logins":    ["user_logon"],
    "logon":     ["user_logon"],
    "logons":    ["user_logon"],
    "logoff":    ["user_logoff"],
    "logout":    ["user_logoff"],
    "malware":   ["malware_detected", "disguised_file_detected"],
    "disguised": ["disguised_file_detected"],
    "commit":    ["code_commit"],
    "commits":   ["code_commit"],
    "code":      ["code_commit"],
    "ticket":    ["ticket_activity"],
    "tickets":   ["ticket_activity"],
    "slack":     ["message_activity"],
    "message":   ["message_activity"],
    "messages":  ["message_activity"],
}
SIZE_WORDS = {"large", "big", "bulk", "huge"}
ALERT_WORDS = {"alert", "alerts"}
INCIDENT_WORDS = {"incident", "incidents", "case", "cases"}
RISK_WORDS = {"risky", "score", "scores", "scored", "riskiest"}
BAND_WORDS = {"critical": "CRITICAL", "high": "HIGH", "medium": "MEDIUM", "moderate": "MEDIUM", "low": "LOW"}
STOPWORDS = {
    "show", "find", "get", "list", "all", "the", "a", "an", "me", "for", "in", "of", "to", "and", "or",
    "with", "from", "by", "who", "what", "when", "where", "that", "this", "is", "are", "was", "were",
    "any", "on", "at", "did", "do", "does", "has", "have", "users", "user", "events", "event", "activity",
    "activities", "records", "data", "risk", "today", "yesterday", "week", "hour", "hours", "after",
    "night", "weekend", "last", "past", "days", "day", "before", "outside", "business", "off", "pipeline",
    "made", "their", "them", "which", "employee", "employees", "account", "accounts",
    "connection", "connections", "connect", "connected", "session", "sessions", "transfer", "transfers",
    "access", "accessed", "accessing", "sent", "send", "visit", "visits", "visited", "happened",
    "suspicious", "unusual", "anomalous", "behaviour", "behavior", "logs", "log",
    "involving", "involve", "involves", "related", "about", "containing", "contains", "contain", "named",
    "like", "into", "onto", "via", "using", "used", "between", "during", "please", "can", "you", "there",
}
BAND_ORDER = ["LOW", "MEDIUM", "HIGH", "CRITICAL"]


def _known_users(db: Session) -> Dict[str, str]:
    rows = db.execute(text("""
        SELECT user_id FROM normalized_events UNION SELECT user_id FROM risk_scores
        UNION SELECT user_id FROM alerts UNION SELECT user_id FROM incident_cases
    """)).fetchall()
    return {str(r[0]).lower(): str(r[0]) for r in rows if r[0]}


def parse_query(db: Session, query: str) -> Dict[str, Any]:
    q = query.lower()
    tokens = re.findall(r"[a-z0-9_.@:-]+", q)
    known = _known_users(db)
    consumed: Set[str] = set()

    users = []
    for t in tokens:
        if t in known and known[t] not in users:
            users.append(known[t])
            consumed.add(t)
    unknown_user = None
    m = re.search(r"\b(?:user|employee)\s+([a-z0-9_.@:-]+)", q)
    if m and m.group(1) not in known and m.group(1) not in STOPWORDS:
        unknown_user = m.group(1)
        consumed.add(unknown_user)

    band = next((BAND_WORDS[t] for t in tokens if t in BAND_WORDS), None)
    consumed.update(t for t in tokens if t in BAND_WORDS)

    time_filter = None
    days_m = re.search(r"\blast\s+(\d+)\s+days?\b", q)
    if days_m:
        time_filter = ("days", int(days_m.group(1)))
    elif "last hour" in q:
        time_filter = ("hours", 1)
    elif "yesterday" in q:
        time_filter = ("yesterday", None)
    elif "today" in q or "24 hours" in q:
        time_filter = ("hours", 24)
    elif "this week" in q or "last week" in q or "past week" in q:
        time_filter = ("days", 7)
    elif "this month" in q or "last month" in q:
        time_filter = ("days", 30)

    hour_filter = None
    if "weekend" in q:
        hour_filter = "weekend"
    elif "midnight" in q or "night" in q:
        hour_filter = "night"
    elif re.search(r"after[\s-]hours|off[\s-]hours|outside business", q):
        hour_filter = "after_hours"

    event_types: List[str] = []
    for t in tokens:
        if t in EVENT_TYPE_WORDS:
            consumed.add(t)
            for et in EVENT_TYPE_WORDS[t]:
                if et not in event_types:
                    event_types.append(et)
    large = any(t in SIZE_WORDS for t in tokens)
    consumed.update(t for t in tokens if t in SIZE_WORDS)

    wants_alerts = any(t in ALERT_WORDS for t in tokens)
    wants_incidents = any(t in INCIDENT_WORDS for t in tokens)
    wants_risk = any(t in RISK_WORDS for t in tokens) or (band is not None and "events" not in tokens and not event_types)
    consumed.update(t for t in tokens if t in ALERT_WORDS | INCIDENT_WORDS | RISK_WORDS)

    terms = [t.strip(".:-") for t in tokens
             if t not in consumed and t not in STOPWORDS and len(t.strip(".:-")) > 2 and not t.isdigit()]
    terms = list(dict.fromkeys(terms))[:4]

    sources = []
    if wants_alerts:
        sources.append("alerts")
    if wants_incidents:
        sources.append("incidents")
    if wants_risk:
        sources.append("risk_scores")
    if not sources or event_types or large or terms:
        sources.insert(0, "events")

    return {
        "sources": sources, "users": users, "unknown_user": unknown_user, "risk_band": band,
        "time_filter": time_filter, "hour_filter": hour_filter, "event_types": event_types,
        "large": large, "terms": terms,
    }


def _bands_for(band: Optional[str]) -> List[str]:
    if band in ("CRITICAL", "HIGH"):
        return BAND_ORDER[BAND_ORDER.index(band):]
    return [band] if band else []


def _time_sql(col: str, tf) -> Optional[str]:
    if not tf:
        return None
    kind, n = tf
    if kind == "days":
        return f"{col} >= NOW() - INTERVAL '{int(n)} days'"
    if kind == "hours":
        return f"{col} >= NOW() - INTERVAL '{int(n)} hours'"
    if kind == "yesterday":
        return f"{col} >= date_trunc('day', NOW()) - INTERVAL '1 day' AND {col} < date_trunc('day', NOW())"
    return None


def _hour_sql(col: str, hf: Optional[str]) -> Optional[str]:
    if hf == "after_hours":
        return f"(EXTRACT(HOUR FROM {col}) < {WORK_START} OR EXTRACT(HOUR FROM {col}) >= {WORK_END})"
    if hf == "night":
        return f"EXTRACT(HOUR FROM {col}) < 6"
    if hf == "weekend":
        return f"EXTRACT(DOW FROM {col}) IN (0, 6)"
    return None


def _latest_scores(db: Session) -> Dict[str, Tuple[int, str]]:
    from app.services.risk_engine import sigmoid_transform, to_display_score, classify_band
    rows = db.execute(text("""
        SELECT DISTINCT ON (user_id) user_id, raw_score_r FROM risk_scores
        WHERE raw_score_r IS NOT NULL ORDER BY user_id, id DESC
    """)).fetchall()
    out = {}
    for uid, raw in rows:
        s = to_display_score(sigmoid_transform(float(raw)))
        out[str(uid)] = (s, classify_band(s))
    return out


def _run(db: Session, base_sql: str, where: List[str], params: Dict[str, Any], order: str, limit: int):
    clause = " AND ".join(where) if where else "TRUE"
    total = db.execute(text(f"SELECT COUNT(*) FROM ({base_sql} WHERE {clause}) s"), params).scalar() or 0
    rows = db.execute(text(f"{base_sql} WHERE {clause} ORDER BY {order} LIMIT :limit"), {**params, "limit": limit}).fetchall()
    return int(total), rows


def execute_threat_hunt(db: Session, query: str, limit: int = 100) -> Dict[str, Any]:
    c = parse_query(db, query)
    scores = _latest_scores(db)
    timeline: List[Dict[str, Any]] = []
    counts: Dict[str, int] = {}

    if c["unknown_user"]:
        return _response(query, c, timeline, counts, db, scores,
                         note=f"No user named '{c['unknown_user']}' exists in the monitored data.")

    band_users = None
    if c["risk_band"]:
        allowed = _bands_for(c["risk_band"])
        band_users = [u for u, (_, b) in scores.items() if b in allowed]

    def user_filter(col: str, where: List[str], params: Dict[str, Any]) -> bool:
        users = c["users"]
        if band_users is not None:
            users = [u for u in (users or band_users) if u in band_users]
            if not users:
                return False
        if users:
            where.append(f"{col} = ANY(:users)")
            params["users"] = users
        return True

    def term_filter(cols: List[str], where: List[str], params: Dict[str, Any]):
        for i, term in enumerate(c["terms"]):
            params[f"t{i}"] = f"%{term}%"
            where.append("(" + " OR ".join(f"{col} ILIKE :t{i}" for col in cols) + ")")

    # Events
    if "events" in c["sources"]:
        where, params = [], {}
        if user_filter("user_id", where, params):
            if c["event_types"]:
                where.append("event_type = ANY(:etypes)")
                params["etypes"] = c["event_types"]
            if c["large"]:
                where.append(f"bytes_transferred > {LARGE_BYTES}")
            for clause in (_time_sql("timestamp", c["time_filter"]), _hour_sql("timestamp", c["hour_filter"])):
                if clause:
                    where.append(clause)
            term_filter(["resource_accessed", "destination_ip", "action_type", "event_type", "COALESCE(detail::text, '')"], where, params)
            total, rows = _run(db, """SELECT id, user_id, timestamp, event_type, action_type, resource_accessed,
                                             destination_ip, bytes_transferred, detail FROM normalized_events""",
                               where, params, "timestamp DESC", limit)
            counts["events"] = total
            for r in rows:
                s = scores.get(str(r[1]))
                timeline.append({
                    "id": r[0], "user_id": str(r[1]), "timestamp": r[2].isoformat() if r[2] else None,
                    "event_type": r[3] or "unknown", "action": r[4] or (r[3] or "event"),
                    "resource": r[5], "destination": r[6], "bytes": int(r[7] or 0) or None,
                    "risk_score": None, "risk_band": None,
                    "user_score": s[0] if s else None, "user_band": s[1] if s else None,
                    "source": "events", "detail": r[8] if isinstance(r[8], dict) else None,
                })

    # Alerts
    if "alerts" in c["sources"]:
        where, params = [], {}
        if c["users"]:
            where.append("user_id = ANY(:users)")
            params["users"] = c["users"]
        if c["risk_band"]:
            where.append("risk_band = ANY(:bands)")
            params["bands"] = _bands_for(c["risk_band"])
        for clause in (_time_sql("created_at", c["time_filter"]), _hour_sql("created_at", c["hour_filter"])):
            if clause:
                where.append(clause)
        term_filter(["message"], where, params)
        total, rows = _run(db, "SELECT id, user_id, risk_band, risk_score, message, created_at, status, incident_id FROM alerts",
                           where, params, "created_at DESC", limit)
        counts["alerts"] = total
        for r in rows:
            timeline.append({
                "id": r[0], "user_id": str(r[1] or "system"), "timestamp": r[5].isoformat() if r[5] else None,
                "event_type": "alert", "action": f"Alert #{r[0]}", "resource": r[4],
                "risk_score": float(r[3]) if r[3] is not None else None, "risk_band": str(r[2]) if r[2] else None,
                "source": "alerts", "link": f"/incidents/{r[7]}" if r[7] else None,
                "detail": {"status": str(r[6]) if r[6] else None},
            })

    # Incidents
    if "incidents" in c["sources"]:
        where, params = [], {}
        if c["users"]:
            where.append("user_id = ANY(:users)")
            params["users"] = c["users"]
        if c["risk_band"]:
            where.append("UPPER(severity) = ANY(:bands)")
            params["bands"] = _bands_for(c["risk_band"])
        for clause in (_time_sql("created_at", c["time_filter"]), _hour_sql("created_at", c["hour_filter"])):
            if clause:
                where.append(clause)
        term_filter(["COALESCE(summary, '')", "case_number"], where, params)
        total, rows = _run(db, "SELECT id, case_number, user_id, severity, status, risk_score, summary, created_at FROM incident_cases",
                           where, params, "created_at DESC", limit)
        counts["incidents"] = total
        for r in rows:
            timeline.append({
                "id": r[0], "user_id": str(r[2] or "system"), "timestamp": r[7].isoformat() if r[7] else None,
                "event_type": "incident", "action": r[1], "resource": r[6],
                "risk_score": float(r[5]) if r[5] is not None else None, "risk_band": str(r[3]).upper() if r[3] else None,
                "source": "incidents", "link": f"/incidents/{r[0]}", "detail": {"status": str(r[4]).upper() if r[4] else None},
            })

    # Users by current risk
    if "risk_scores" in c["sources"]:
        allowed = _bands_for(c["risk_band"])
        matched = [(u, s, b) for u, (s, b) in scores.items()
                   if (not allowed or b in allowed) and (not c["users"] or u in c["users"])]
        matched.sort(key=lambda x: x[1], reverse=True)
        counts["users"] = len(matched)
        when = dict(db.execute(text("""
            SELECT DISTINCT ON (user_id) user_id, computed_at FROM risk_scores ORDER BY user_id, id DESC
        """)).fetchall())
        for u, s, b in matched[:limit]:
            at = when.get(u)
            timeline.append({
                "id": abs(hash(u)) % 10**9, "user_id": u, "timestamp": at.isoformat() if at else None,
                "event_type": "risk_score", "action": "Current risk score", "resource": None,
                "risk_score": s, "risk_band": b, "source": "risk_scores", "link": f"/users/{u}",
            })

    timeline.sort(key=lambda t: t.get("timestamp") or "", reverse=True)
    return _response(query, c, timeline[:limit], counts, db, scores)


def _response(query, c, timeline, counts, db, scores, note: Optional[str] = None) -> Dict[str, Any]:
    latest = db.execute(text("SELECT MAX(timestamp) FROM normalized_events")).scalar()
    hits: Dict[str, int] = {}
    for t in timeline:
        hits[t["user_id"]] = hits.get(t["user_id"], 0) + 1
    user_summary = sorted(
        [{"user_id": u, "hits": n, "score": scores.get(u, (None, None))[0], "risk_band": scores.get(u, (None, None))[1]}
         for u, n in hits.items()],
        key=lambda x: (-x["hits"], x["user_id"]))
    tf = c["time_filter"]
    time_label = None
    if tf:
        time_label = {"days": f"Last {tf[1]} days", "hours": "Last hour" if tf[1] == 1 else f"Last {tf[1]} hours",
                      "yesterday": "Yesterday"}[tf[0]]
    hour_label = {"after_hours": f"Outside {WORK_START:02d}:00–{WORK_END:02d}:00", "night": "00:00–06:00",
                  "weekend": "Weekends"}.get(c["hour_filter"])
    band_label = None
    if c["risk_band"]:
        band_label = f"{c['risk_band']} or above" if c["risk_band"] in ("HIGH",) else c["risk_band"]
    criteria = {
        "sources": c["sources"], "users": c["users"], "risk_band": band_label, "time_filter": time_label,
        "hour_filter": hour_label, "event_types": c["event_types"], "large_transfers": c["large"],
        "keywords": c["terms"],
    }
    return {
        "query": query,
        "matched_events_count": sum(counts.values()),
        "counts": counts,
        "extracted_criteria": criteria,
        "generated_sql_filter": "; ".join(f"{k}={v}" for k, v in criteria.items() if v),
        "timeline": timeline,
        "user_summary": user_summary,
        "latest_event_at": latest.isoformat() if latest else None,
        "note": note,
    }
