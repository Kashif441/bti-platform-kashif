"""
app/services/nlp_service.py
M5.1 Natural Language Threat Hunting Query Engine.
Translates analyst questions into SQL filters over audit_log + risk_scores.
"""
import re
import logging
from typing import Dict, Any, List
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

# Keyword → SQL clause for normalized_events (if table exists)
KEYWORD_FILTERS = {
    "usb":          "action_type ILIKE '%usb%' OR resource_accessed ILIKE '%usb%'",
    "removable":    "action_type ILIKE '%usb%' OR action_type ILIKE '%removable%'",
    "payroll":      "resource_accessed ILIKE '%payroll%' OR destination_ip ILIKE '%payroll%'",
    "database":     "resource_accessed ILIKE '%db%' OR resource_accessed ILIKE '%database%'",
    "vpn":          "event_type = 'vpn' OR action_type ILIKE '%vpn%'",
    "login":        "action_type ILIKE '%login%' OR action_type ILIKE '%logon%'",
    "failed login": "action_type ILIKE '%fail%' AND action_type ILIKE '%login%'",
    "download":     "action_type ILIKE '%download%' OR bytes_transferred > 5000000",
    "bulk":         "bytes_transferred > 5000000",
    "exfil":        "action_type ILIKE '%share%' OR bytes_transferred > 10000000",
    "print":        "action_type ILIKE '%print%'",
    "email":        "event_type ILIKE '%email%' OR event_type ILIKE '%mail%'",
    "forward":      "action_type ILIKE '%forward%'",
    "external":     "destination_ip NOT ILIKE '192.168.%' AND destination_ip NOT ILIKE '10.%' AND destination_ip IS NOT NULL",
    "file":         "event_type ILIKE '%file%'",
    "new device":   "action_type ILIKE '%new%device%' OR action_type ILIKE '%device%connect%'",
}

# Keyword → audit_log action patterns (fallback when normalized_events is empty)
AUDIT_KEYWORD_FILTERS = {
    "pipeline":     "a.action ILIKE '%PIPELINE%'",
    "alert":        "a.action ILIKE '%ALERT%'",
    "incident":     "a.action ILIKE '%INCIDENT%'",
    "suspend":      "a.action ILIKE '%SUSPENSION%'",
    "login":        "a.action ILIKE '%LOGIN%'",
    "critical":     "a.detail::text ILIKE '%CRITICAL%'",
    "high":         "a.detail::text ILIKE '%HIGH%'",
    "medium":       "a.detail::text ILIKE '%MEDIUM%'",
    "exfil":        "a.detail::text ILIKE '%exfil%'",
    "usb":          "a.detail::text ILIKE '%usb%' OR a.detail::text ILIKE '%device%'",
    "email":        "a.detail::text ILIKE '%email%'",
    "file":         "a.detail::text ILIKE '%file%'",
}


def parse_natural_language_query(query: str) -> Dict[str, Any]:
    """
    Extracts structured hunting criteria from a natural language query.
    Returns: user_id, time_filter, hour_filter, keywords, risk_band filter.
    """
    q = query.lower()
    filters_norm = []   # for normalized_events
    filters_audit = []  # for audit_log fallback
    extracted = {
        "keywords":    [],
        "user_id":     None,
        "time_filter": None,
        "hour_filter": None,
        "risk_band":   None,
    }

    # 1. User identification
    user_match = re.search(r'\b(?:user|usr|emp|employee)[\s_-]+([a-zA-Z0-9_]+)\b', q)
    if user_match:
        candidate = user_match.group(1)
        if candidate.upper() not in ("S", "ID", "NAME", "ALL", "WHO", "THAT", "WITH"):
            extracted["user_id"] = candidate
            filters_norm.append("user_id ILIKE :user_id")
            filters_audit.append("a.actor ILIKE :user_id")

    # 2. Risk band keywords
    if any(w in q for w in ["critical", "critically"]):
        extracted["risk_band"] = "CRITICAL"
    elif any(w in q for w in ["high risk", "high-risk", "high band"]):
        extracted["risk_band"] = "HIGH"
    elif any(w in q for w in ["medium risk", "medium band", "moderate"]):
        extracted["risk_band"] = "MEDIUM"
    elif any(w in q for w in ["low risk", "low band", "lowest", "safest", "no threat", "clean"]):
        extracted["risk_band"] = "LOW"

    # 3. Time-of-day filters
    if "midnight" in q or "after midnight" in q:
        extracted["hour_filter"] = "00:00–05:00"
        filters_norm.append("EXTRACT(HOUR FROM timestamp) >= 0 AND EXTRACT(HOUR FROM timestamp) < 6")
        filters_audit.append("EXTRACT(HOUR FROM a.created_at) >= 0 AND EXTRACT(HOUR FROM a.created_at) < 6")
    elif "after hours" in q or "off hours" in q or "after-hours" in q:
        extracted["hour_filter"] = "Outside 09:00–18:00"
        filters_norm.append("(EXTRACT(HOUR FROM timestamp) < 9 OR EXTRACT(HOUR FROM timestamp) >= 18)")
        filters_audit.append("(EXTRACT(HOUR FROM a.created_at) < 9 OR EXTRACT(HOUR FROM a.created_at) >= 18)")
    elif "weekend" in q:
        extracted["hour_filter"] = "Weekend"
        filters_norm.append("EXTRACT(DOW FROM timestamp) IN (0, 6)")
        filters_audit.append("EXTRACT(DOW FROM a.created_at) IN (0, 6)")

    # 4. Relative date filters
    if "last week" in q or "this week" in q:
        extracted["time_filter"] = "Last 7 days"
        filters_norm.append("timestamp >= NOW() - INTERVAL '7 days'")
        filters_audit.append("a.created_at >= NOW() - INTERVAL '7 days'")
    elif "yesterday" in q:
        extracted["time_filter"] = "Yesterday"
        filters_norm.append("timestamp >= NOW() - INTERVAL '2 days' AND timestamp < NOW() - INTERVAL '1 day'")
        filters_audit.append("a.created_at >= NOW() - INTERVAL '2 days' AND a.created_at < NOW() - INTERVAL '1 day'")
    elif "today" in q or "last 24 hours" in q or "24 hours" in q:
        extracted["time_filter"] = "Last 24 hours"
        filters_norm.append("timestamp >= NOW() - INTERVAL '24 hours'")
        filters_audit.append("a.created_at >= NOW() - INTERVAL '24 hours'")
    elif "last hour" in q:
        extracted["time_filter"] = "Last hour"
        filters_norm.append("timestamp >= NOW() - INTERVAL '1 hour'")
        filters_audit.append("a.created_at >= NOW() - INTERVAL '1 hour'")

    # 5. Keyword filters
    for word, sql_clause in KEYWORD_FILTERS.items():
        if word in q:
            extracted["keywords"].append(word)
            filters_norm.append(f"({sql_clause})")

    for word, sql_clause in AUDIT_KEYWORD_FILTERS.items():
        if word in q and sql_clause not in filters_audit:
            if word not in [k for k in KEYWORD_FILTERS if k in q]:
                extracted["keywords"].append(word) if word not in extracted["keywords"] else None
            filters_audit.append(f"({sql_clause})")

    # Escape % in static ILIKE patterns to %% for psycopg2
    # (bind params like :user_id are fine — psycopg2 only interprets %name% as placeholders)
    def _escape_pct(s: str) -> str:
        # Only escape % that are part of ILIKE patterns (not bind param markers)
        # We do this by replacing standalone % (not followed by () with %%)
        import re as _re
        return _re.sub(r"(?<!%)%(?![%(])", "%%", s)

    norm_where  = " AND ".join(_escape_pct(f) for f in filters_norm)  if filters_norm  else "1=1"
    audit_where = " AND ".join(_escape_pct(f) for f in filters_audit) if filters_audit else "1=1"

    return {
        "norm_where":    norm_where,
        "audit_where":   audit_where,
        "extracted_entities": extracted,
        # Legacy key for schema compatibility
        "where_clause":  norm_where,
    }


def _safe_rollback(db: Session):
    try:
        db.rollback()
    except Exception:
        pass



def execute_threat_hunt(db: Session, query: str, limit: int = 50) -> Dict[str, Any]:
    """
    Multi-source threat hunt:
      1. normalized_events  (SIEM table — may be empty)
      2. alerts table       (when query mentions alerts)
      3. incidents table    (when query mentions incidents)
      4. risk_scores        (when query mentions risk bands or user scores)
      5. audit_log          (general fallback — always has data after pipeline runs)
    Results are enriched with MITRE ATT&CK TTPs per user from event_explanations.
    """
    from app.services.risk_engine import sigmoid_transform, to_display_score

    parsed   = parse_natural_language_query(query)
    criteria = parsed["extracted_entities"]
    timeline: List[Dict] = []
    q_lower  = query.lower()


    uid_val  = criteria.get("user_id")    # raw user id string or None
    band_val = criteria.get("risk_band")  # 'CRITICAL' / 'HIGH' / 'MEDIUM' / 'LOW' / None

    # ── Helper: build time WHERE fragment for a column ─────────────────────────
    def _time_clause(col: str) -> str:
        """Return SQL time restriction for a given timestamp column."""
        if "last week" in q_lower or "this week" in q_lower:
            return f"{col} >= NOW() - INTERVAL '7 days'"
        if "yesterday" in q_lower:
            return f"{col} >= NOW() - INTERVAL '2 days' AND {col} < NOW() - INTERVAL '1 day'"
        if "today" in q_lower or "24 hours" in q_lower:
            return f"{col} >= NOW() - INTERVAL '24 hours'"
        if "last hour" in q_lower:
            return f"{col} >= NOW() - INTERVAL '1 hour'"
        return ""

    # ── 1. normalized_events ───────────────────────────────────────────────────
    try:
        sql = text(f"""
            SELECT id, event_id, user_id, timestamp, event_type, action_type,
                   resource_accessed, destination_ip, bytes_transferred
            FROM normalized_events
            WHERE {parsed['norm_where']}
            ORDER BY timestamp DESC
            LIMIT :limit
        """)
        params: Dict[str, Any] = {"limit": limit}
        if uid_val:
            params["user_id"] = f"%{uid_val}%"
        rows = db.execute(sql, params).fetchall()
        for r in rows:
            timeline.append({
                "id": r[0], "event_id": r[1], "user_id": r[2],
                "timestamp":   r[3].isoformat() if r[3] else None,
                "event_type":  r[4] or "UNKNOWN",
                "action":      r[5] or "—",
                "resource":    r[6], "destination": r[7], "bytes": r[8],
                "risk_score":  None, "risk_band": None, "source": "normalized_events",
            })
    except Exception as e:
        logger.debug(f"normalized_events skipped: {e}")
        _safe_rollback(db)

    # ── 2. alerts table ────────────────────────────────────────────────────────
    if any(w in q_lower for w in ("alert", "alerts")):
        try:
            parts = ["1=1"]
            params_a: Dict[str, Any] = {"limit": limit}
            if uid_val:
                parts.append("user_id ILIKE :user_id")
                params_a["user_id"] = f"%{uid_val}%"
            if band_val:
                parts.append(f"risk_band = '{band_val}'")
            tc = _time_clause("created_at")
            if tc:
                parts.append(tc)
            where = " AND ".join(parts)
            rows = db.execute(text(f"""
                SELECT id, user_id, risk_band, message, created_at
                FROM alerts
                WHERE {where}
                ORDER BY created_at DESC
                LIMIT :limit
            """), params_a).fetchall()
            for r in rows:
                timeline.append({
                    "id": r[0], "event_id": None, "user_id": r[1] or "system",
                    "timestamp":  r[4].isoformat() if r[4] else None,
                    "event_type": "ALERT",
                    "action":     "ALERT_CREATED",
                    "resource":   f"alert #{r[0]}",
                    "destination": None, "bytes": None,
                    "risk_score": None,
                    "risk_band":  str(r[2]) if r[2] else None,
                    "source":     "alerts",
                    "detail":     {"message": r[3], "risk_band": str(r[2]) if r[2] else None},
                })
        except Exception as e:
            logger.debug(f"alerts query failed: {e}")
            _safe_rollback(db)

    # ── 3. incidents table ────────────────────────────────────────────────────
    if any(w in q_lower for w in ("incident", "incidents", "case")):
        try:
            parts = ["1=1"]
            params_i: Dict[str, Any] = {"limit": limit}
            if uid_val:
                parts.append("user_id ILIKE :user_id")
                params_i["user_id"] = f"%{uid_val}%"
            if band_val:
                parts.append(f"severity = '{band_val}'")
            tc = _time_clause("created_at")
            if tc:
                parts.append(tc)
            where = " AND ".join(parts)
            rows = db.execute(text(f"""
                SELECT id, case_number, user_id, severity, status, risk_score, summary, created_at
                FROM incidents
                WHERE {where}
                ORDER BY created_at DESC
                LIMIT :limit
            """), params_i).fetchall()
            for r in rows:
                timeline.append({
                    "id": r[0], "event_id": r[1], "user_id": r[2] or "system",
                    "timestamp":  r[7].isoformat() if r[7] else None,
                    "event_type": "INCIDENT",
                    "action":     "INCIDENT_CREATED",
                    "resource":   r[1] or f"incident #{r[0]}",
                    "destination": None, "bytes": None,
                    "risk_score": float(r[5]) if r[5] else None,
                    "risk_band":  str(r[3]) if r[3] else None,
                    "source":     "incidents",
                    "detail":     {"case": r[1], "status": r[4], "summary": r[6], "severity": str(r[3]) if r[3] else None},
                })
        except Exception as e:
            logger.debug(f"incidents query failed: {e}")
            _safe_rollback(db)

    # ── 4. risk_scores — for band/user queries ─────────────────────────────────
    if band_val or (uid_val and not timeline):
        try:
            parts = ["1=1"]
            params_r: Dict[str, Any] = {"limit": limit}
            if uid_val:
                parts.append("user_id ILIKE :user_id")
                params_r["user_id"] = f"%{uid_val}%"
            if band_val == "CRITICAL":
                parts.append("risk_band = 'CRITICAL'")
            elif band_val == "HIGH":
                parts.append("risk_band IN ('HIGH','CRITICAL')")
            elif band_val == "MEDIUM":
                parts.append("risk_band = 'MEDIUM'")
            elif band_val == "LOW":
                parts.append("risk_band = 'LOW'")
            tc = _time_clause("computed_at")
            if tc:
                parts.append(tc)
            hour_f = criteria.get("hour_filter")
            if hour_f:
                if "Outside" in hour_f:
                    parts.append("(EXTRACT(HOUR FROM computed_at) < 9 OR EXTRACT(HOUR FROM computed_at) >= 18)")
                elif "00:00" in hour_f:
                    parts.append("EXTRACT(HOUR FROM computed_at) < 6")
            where = " AND ".join(parts)
            rows = db.execute(text(f"""
                SELECT id, user_id, raw_score_r, risk_band, computed_at
                FROM risk_scores
                WHERE {where}
                ORDER BY computed_at DESC
                LIMIT :limit
            """), params_r).fetchall()
            for r in rows:
                display = to_display_score(sigmoid_transform(float(r[2]))) if r[2] is not None else None
                band    = str(r[3]) if r[3] else None
                timeline.append({
                    "id": r[0], "event_id": None, "user_id": r[1] or "unknown",
                    "timestamp":  r[4].isoformat() if r[4] else None,
                    "event_type": "RISK_SCORE",
                    "action":     "RISK_COMPUTED",
                    "resource":   f"risk_score #{r[0]}",
                    "destination": None, "bytes": None,
                    "risk_score": display,
                    "risk_band":  band,
                    "source":     "risk_scores",
                    "detail":     {"display_score": display, "risk_band": band, "raw_score_r": float(r[2]) if r[2] else None},
                })
        except Exception as e:
            logger.debug(f"risk_scores query failed: {e}")
            _safe_rollback(db)

    # ── 5. audit_log — runs if nothing found yet ──────────────────────────────
    # Extract meaningful words from the raw query for free-text search.
    # Skip stopwords and words already handled by other strategies.
    STOPWORDS = {"show", "find", "get", "list", "all", "the", "a", "an", "me",
                 "for", "in", "of", "to", "and", "or", "with", "from", "by",
                 "who", "what", "when", "where", "that", "this", "is", "are",
                 "users", "user", "events", "event", "data", "records"}
    raw_words = [w for w in re.sub(r"[^a-z0-9 ]", " ", q_lower).split()
                 if len(w) > 2 and w not in STOPWORDS]

    # Words not already captured by keyword lists become free-text search terms
    known = set(criteria.get("keywords", []))
    free_words = [w for w in raw_words if w not in known
                  and w not in ("critical", "high", "medium", "low", "lowest",
                                "highest", "today", "yesterday", "week", "hour",
                                "hours", "after", "before", "last", "this")]

    if not timeline:
        try:
            parts = ["1=1"]
            params_au: Dict[str, Any] = {"limit": limit}

            if uid_val:
                parts.append("actor ILIKE :user_id")
                params_au["user_id"] = f"%{uid_val}%"

            # Free-text: match any word against action, entity_type, detail
            for i, word in enumerate(free_words[:3]):
                key = f"fw{i}"
                params_au[key] = f"%{word}%"
                parts.append(
                    f"(a.action ILIKE :{key} OR a.entity_type ILIKE :{key} "
                    f"OR a.detail::text ILIKE :{key})"
                )

            tc = _time_clause("created_at")
            if tc:
                parts.append(tc)
            hour_f = criteria.get("hour_filter")
            if hour_f and "Outside" in hour_f:
                parts.append("(EXTRACT(HOUR FROM created_at) < 9 OR EXTRACT(HOUR FROM created_at) >= 18)")

            where = " AND ".join(parts)
            rows = db.execute(text(f"""
                SELECT a.id, a.actor, a.action, a.entity_type, a.entity_id,
                       a.detail, a.created_at,
                       r.raw_score_r, r.risk_band
                FROM audit_log a
                LEFT JOIN LATERAL (
                    SELECT raw_score_r, risk_band
                    FROM risk_scores
                    WHERE user_id = a.actor
                    ORDER BY computed_at DESC
                    LIMIT 1
                ) r ON true
                WHERE {where}
                ORDER BY a.created_at DESC
                LIMIT :limit
            """), params_au).fetchall()

            seen: set = set()
            for row in rows:
                if row[0] in seen:
                    continue
                seen.add(row[0])
                detail = row[5] or {}
                if not isinstance(detail, dict):
                    detail = {}
                display_score = None
                band = None
                if row[7] is not None:
                    display_score = to_display_score(sigmoid_transform(float(row[7])))
                    band = str(row[8]) if row[8] else None
                elif "display_score" in detail:
                    display_score = detail["display_score"]
                    band = detail.get("risk_band")
                timeline.append({
                    "id": row[0], "event_id": None, "user_id": row[1] or "system",
                    "timestamp":   row[6].isoformat() if row[6] else None,
                    "event_type":  row[3] or "AUDIT",
                    "action":      row[2] or "EVENT",
                    "resource":    f"{row[3]} #{row[4]}" if row[4] else str(row[3] or "—"),
                    "destination": None, "bytes": None,
                    "risk_score":  display_score,
                    "risk_band":   band,
                    "source":      "audit_log",
                    "detail":      detail,
                })
        except Exception as e:
            logger.error(f"audit_log fallback failed: {e}")
            _safe_rollback(db)

    # Add matched free-text words to criteria so frontend can show them as tags
    if free_words:
        criteria["keywords"] = criteria.get("keywords", []) + free_words[:3]


    return {
        "query":                query,
        "matched_events_count": len(timeline),
        "extracted_criteria":   criteria,
        "generated_sql_filter": parsed["audit_where"],
        "timeline":             timeline[:limit],
    }
