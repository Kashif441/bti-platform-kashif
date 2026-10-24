"""
Builds real SHAP explanations for a user from their recorded events.

Events are aggregated into the 13 daily features the XGBoost model was trained on
(same construction as the CERT feature pipeline), every day is scored, and the
riskiest day is explained with SHAP TreeExplainer on the scoring model itself.
"""
import logging
from collections import defaultdict
from typing import Any, Dict, List, Optional

import numpy as np
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

WORK_START, WORK_END = 9, 18
FILE_EVENTS = {"file_access", "file_copy", "usb_file_copy"}

_xgb_explainer = None


def _empty_day() -> Dict[str, Any]:
    return {
        "login_count": 0, "after_hours_logins": 0, "logoff_count": 0,
        "file_ops_count": 0, "exe_file_count": 0, "http_count": 0,
        "urls": set(), "device_events": 0,
        "emails_sent": 0, "emails_after_hours": 0, "attachments": [],
    }


def build_daily_features(events) -> Dict[Any, Dict[str, float]]:
    days: Dict[Any, Dict[str, Any]] = defaultdict(_empty_day)
    for e in events:
        if not e.timestamp:
            continue
        d = days[e.timestamp.date()]
        et = (e.event_type or "").lower()
        after_hours = not (WORK_START <= e.timestamp.hour < WORK_END)
        res = e.resource_accessed or ""
        detail = e.detail if isinstance(e.detail, dict) else {}

        if et == "user_logon":
            d["login_count"] += 1
            d["after_hours_logins"] += int(after_hours)
        elif et == "user_logoff":
            d["logoff_count"] += 1
        elif et in FILE_EVENTS:
            d["file_ops_count"] += 1
            d["exe_file_count"] += int(res.lower().endswith(".exe"))
        elif et == "http_activity":
            d["http_count"] += 1
            if res:
                d["urls"].add(res)
        elif et == "usb_device":
            d["device_events"] += 1
        elif et == "email_activity":
            d["emails_sent"] += int(detail.get("emails_sent", 1) or 0)
            d["emails_after_hours"] += int(detail.get("emails_after_hours", 0) or 0)
            if detail.get("avg_attachments") is not None:
                d["attachments"].append(float(detail["avg_attachments"]))

    out = {}
    for day, d in days.items():
        logins = d["login_count"]
        out[day] = {
            "login_count":        logins,
            "after_hours_logins": d["after_hours_logins"],
            "logoff_count":       d["logoff_count"],
            "file_ops_count":     d["file_ops_count"],
            "exe_file_count":     d["exe_file_count"],
            "http_count":         d["http_count"],
            "unique_urls":        len(d["urls"]),
            "device_events":      d["device_events"],
            "emails_sent":        d["emails_sent"],
            "emails_after_hours": d["emails_after_hours"],
            "avg_attachments":    round(float(np.mean(d["attachments"])), 2) if d["attachments"] else 0.0,
            "session_ratio":      round(min(d["logoff_count"] / (logins + 1), 10.0), 3),
            "after_hrs_ratio":    round(min(d["after_hours_logins"] / (logins + 1), 1.0), 3),
        }
    return out


def explain_features(features: Dict[str, float]) -> Dict[str, Any]:
    """SHAP attribution of the XGBoost insider-threat model for one feature vector."""
    global _xgb_explainer
    import shap
    from app.services.xgboost_service import XGBoostService
    from app.services.shap_explainer import format_top5

    svc = XGBoostService.get_instance()
    if _xgb_explainer is None:
        _xgb_explainer = shap.TreeExplainer(svc.model)

    cols = svc.feature_columns
    X = svc.scaler.transform(np.array([[float(features.get(c, 0.0)) for c in cols]]))
    shap_vals = _xgb_explainer.shap_values(X)
    if isinstance(shap_vals, list):
        shap_vals = shap_vals[-1]
    score = float(svc.model.predict_proba(X)[0][1])
    return {
        "model": "xgboost",
        "probability": round(score, 4),
        "top_features": format_top5(cols, np.array(shap_vals)[0], observed_values=features),
    }


ACTIONS = {
    "CRITICAL": "Contain the account, preserve forensic evidence and escalate to incident response.",
    "HIGH":     "Escalate to a SOC analyst for review within the day.",
    "MEDIUM":   "Monitor this user's activity over the next 48 hours.",
    "LOW":      "No action needed. Continue routine monitoring.",
}


def _fmt(v) -> str:
    return f"{v:g}" if isinstance(v, float) else str(v)


def build_factual_summary(display: int, band: str, day, probability: float,
                          top: List[Dict[str, Any]], daily: Dict[Any, Dict[str, float]], n_events: int) -> str:
    from app.services.explanation_formatter import FEATURE_LABELS

    def label(f):
        return FEATURE_LABELS.get(f, (f.replace("_", " ").title(),))[0]

    def line(f):
        name, obs = f["feature"], f.get("observed_value", 0) or 0
        avg = float(np.mean([d.get(name, 0) for d in daily.values()]))
        verb = "raised" if f["direction"] == "increased_risk" else "lowered"
        return (f"{label(name)}: {_fmt(obs)} on this day vs. a daily average of {avg:.1f} "
                f"for this user; {verb} the model's risk estimate (SHAP {f['shap_value']:+.3f}).")

    drivers = [f for f in top if f["direction"] == "increased_risk"]
    protective = [f for f in top if f["direction"] == "reduced_risk"]
    context = (f"The model's riskiest day for this user was {day.isoformat()}, analysed from "
               f"{n_events} recorded events across {len(daily)} days. On that day the insider-threat "
               f"model estimated a {probability * 100:.0f}% probability of malicious behaviour.")

    parts = [f"THREAT SCORE: {display}/100 | {band}", context]
    if drivers:
        parts.append("TOP RISK INDICATORS:\n" + "\n".join(f"{i+1}. {line(f)}" for i, f in enumerate(drivers)))
    if protective:
        parts.append("PROTECTIVE FACTORS:\n" + "\n".join(f"{i+1}. {line(f)}" for i, f in enumerate(protective)))
    parts.append(f"RECOMMENDED ACTION: {ACTIONS.get(band, ACTIONS['HIGH'])}")
    return "\n\n".join(parts)


def generate_user_explanation(db: Session, user_id: str):
    """Create (or refresh) the explanation attached to the user's latest risk score.
    Returns the EventExplanation, or None when the user has no score or no events."""
    from app.models.event import NormalizedEvent
    from app.models.risk import RiskScore
    from app.models.explain import EventExplanation
    from app.services.xgboost_service import XGBoostService
    from app.services.risk_engine import sigmoid_transform, to_display_score
    from app.services.mitre_mapper import map_top_features_to_ttps

    rs = (db.query(RiskScore).filter(RiskScore.user_id == user_id)
          .order_by(RiskScore.id.desc()).first())
    if not rs or rs.raw_score_r is None:
        return None

    events = db.query(NormalizedEvent).filter(NormalizedEvent.user_id == user_id).all()
    daily = build_daily_features(events)
    if not daily:
        return None

    svc = XGBoostService.get_instance()
    riskiest_day = max(daily, key=lambda d: svc.predict(daily[d]))
    result = explain_features(daily[riskiest_day])
    top = result["top_features"]

    display = to_display_score(sigmoid_transform(rs.raw_score_r))
    band = str(getattr(rs.risk_band, "value", rs.risk_band))
    summary = build_factual_summary(display, band, riskiest_day, result["probability"], top, daily, len(events))
    ttps = map_top_features_to_ttps(top)

    rec = db.query(EventExplanation).filter(EventExplanation.risk_score_id == rs.id).first()
    if rec:
        rec.plain_language_summary, rec.top_reasons, rec.mitre_ttps = summary, top, ttps
    else:
        rec = EventExplanation(risk_score_id=rs.id, user_id=user_id,
                               plain_language_summary=summary, top_reasons=top, mitre_ttps=ttps)
        db.add(rec)
    db.commit()
    db.refresh(rec)
    logger.info("Generated explanation for %s from %d events (riskiest day %s)", user_id, len(events), riskiest_day)
    return rec
