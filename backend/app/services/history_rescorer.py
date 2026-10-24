"""
Rebuilds a user's risk history from their recorded events.

Each day is scored the way the live pipeline scores an event:
  A  XGBoost insider-threat probability for the day's 13 features
  B  deviation from the user's baseline built only from the preceding days (max 14)
  C  context indicators observable in the events
  D  asset tier (events carry no asset id, so the pipeline default TIER2 applies)
"""
import logging
from datetime import datetime, time
from typing import Any, Dict, List

from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

PRIVILEGED_ROLES = {"admin", "it_head"}
EXFIL_EVENTS = {"usb_file_copy", "malware_detected", "disguised_file_detected"}


def _is_privileged(db: Session, user_id: str) -> bool:
    from sqlalchemy import func, or_
    from app.models.user import User
    local = user_id.replace("_", ".").lower()
    user = (db.query(User)
            .filter(or_(func.lower(User.email).like(f"{local}@%"), func.lower(User.email) == user_id.lower()))
            .first())
    role = getattr(getattr(user, "role", None), "value", None) if user else None
    return role in PRIVILEGED_ROLES


def rescore_user_history(db: Session, user_id: str) -> List[Dict[str, Any]]:
    from app.models.event import NormalizedEvent
    from app.models.risk import RiskScore
    from app.models.anomaly import AnomalyScore
    from app.services.user_explainer import build_daily_features
    from app.services.xgboost_service import XGBoostService
    from app.services.baseline_service import BaselineService, BASELINE_WINDOW_DAYS
    from app.services.risk_engine import (
        compute_context_score, asset_tier_to_signal_d, fuse_signals,
        sigmoid_transform, to_display_score, classify_band, get_current_weights,
    )

    events = db.query(NormalizedEvent).filter(NormalizedEvent.user_id == user_id).all()
    daily = build_daily_features(events)
    if not daily:
        return []

    exfil_days = {e.timestamp.date() for e in events if e.timestamp and (e.event_type or "") in EXFIL_EVENTS}
    privileged = _is_privileged(db, user_id)
    xgb, baseline = XGBoostService.get_instance(), BaselineService()
    signal_d = asset_tier_to_signal_d("TIER2")
    w = get_current_weights()

    days = sorted(daily)
    out = []
    for i, day in enumerate(days):
        feats = daily[day]
        prior = days[max(0, i - BASELINE_WINDOW_DAYS):i]
        profile = baseline.compute_baseline_stats([daily[p] for p in prior])
        signal_b = baseline.compute_deviation(feats, profile) if prior else 0.0
        signal_a = round(xgb.predict(feats), 4)
        context = {
            "is_privileged_user":          privileged,
            "is_termination_period":       False,
            "has_policy_violation_flag":   False,
            "is_after_hours_access":       bool(feats["after_hours_logins"] or feats["emails_after_hours"]),
            "has_recent_data_exfil_alert": day in exfil_days,
        }
        signal_c = compute_context_score(context)
        raw_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
        prob = sigmoid_transform(raw_r)
        display = to_display_score(prob)
        stamp = datetime.combine(day, time(23, 59, 59))

        db.add(RiskScore(
            user_id=user_id, signal_a=signal_a, signal_b=signal_b, signal_c=signal_c, signal_d=signal_d,
            raw_score_r=raw_r, probability_p=prob, risk_band=classify_band(display),
            alpha=w["alpha"], beta=w["beta"], gamma=w["gamma"], delta=w["delta"],
            context_snapshot=context, computed_at=stamp,
        ))
        db.add(AnomalyScore(user_id=user_id, if_score=signal_a, lstm_score=0.0, signal_a=signal_a,
                            feature_snapshot=feats, scored_at=stamp))
        out.append({"day": day.isoformat(), "A": signal_a, "B": signal_b, "C": signal_c, "R": raw_r, "score": display})

    db.commit()
    logger.info("Rescored %s: %d days from %d events", user_id, len(days), len(events))
    return out
