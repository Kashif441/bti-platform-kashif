"""
Behavioral Baseline Service (Signal B)
Computes 14-day rolling historical statistics and personal Z-score deviations.
"""
import numpy as np
from typing import Dict, Any, List, Optional
from datetime import datetime, timedelta
import logging

logger = logging.getLogger("bti.services.baseline")

# Core behavioral dimensions monitored per employee
BASELINE_METRICS = [
    "login_count",
    "after_hours_logins",
    "file_ops_count",
    "exe_file_count",
    "device_events",
    "emails_sent",
    "emails_after_hours"
]

class BaselineService:
    def __init__(self):
        pass

    def compute_baseline_stats(self, historical_daily_records: List[Dict[str, float]]) -> Dict[str, Any]:
        """
        Calculates rolling mean (mu) and standard deviation (sigma) for each metric
        over up to 14 days of history.
        
        Args:
            historical_daily_records: List of dicts, where each dict has metric counts for a day.
            
        Returns:
            Dict of dimensions: {"login_count": {"mean": 1.2, "std": 0.4}, ...}
        """
        history_days = len(historical_daily_records)
        dimensions = {}

        if history_days == 0:
            # Default fallback dimensions if zero history exists
            for metric in BASELINE_METRICS:
                dimensions[metric] = {"mean": 0.0, "std": 1.0}
            return {"history_days": 0, "dimensions": dimensions}

        for metric in BASELINE_METRICS:
            values = [float(record.get(metric, 0.0)) for record in historical_daily_records]
            mean_val = float(np.mean(values))
            std_val = float(np.std(values))
            
            # Floor std at 1e-4 to prevent division by zero for steady-state activities
            std_val = max(std_val, 1e-4)

            dimensions[metric] = {
                "mean": round(mean_val, 4),
                "std": round(std_val, 4)
            }

        return {
            "history_days": history_days,
            "dimensions": dimensions
        }

    def compute_deviation(
        self,
        current_event: Dict[str, float],
        baseline_profile: Dict[str, Any]
    ) -> float:
        """
        Calculates Signal B: The normalized deviation score in [0.0, 1.0]
        comparing today's activity against the user's personal baseline.
        
        Formula:
            Z_i = (x_current - mu_i) / max(sigma_i, 1e-4)
            Signal_B = tanh(avg(max(0, Z_i)) / 2.0)
            if history_days < 3: Signal_B *= 0.5 (Cold Start Damping)
        """
        history_days = baseline_profile.get("history_days", 0)
        dimensions = baseline_profile.get("dimensions", {})

        z_scores = []

        for metric in BASELINE_METRICS:
            val = float(current_event.get(metric, 0.0))
            metric_stats = dimensions.get(metric, {"mean": 0.0, "std": 1.0})
            
            mu = metric_stats["mean"]
            sigma = max(metric_stats["std"], 1e-4)

            # We only care about excess / abnormal spikes above baseline (positive deviation)
            z = (val - mu) / sigma
            z_excess = max(0.0, z)
            z_scores.append(z_excess)

        # Average positive deviation across all monitored dimensions
        avg_z = float(np.mean(z_scores)) if z_scores else 0.0

        # Map Z-scores to [0.0, 1.0] using hyperbolic tangent
        # Z = 0 -> 0.0 (Normal)
        # Z = 2.0 (2 std devs above normal) -> ~0.76 (High deviation)
        # Z = 3.0+ -> ~0.90+ (Extreme deviation)
        signal_b = float(np.tanh(avg_z / 2.0))

        # Apply Cold-Start Heuristic (< 3 days of historical records)
        if history_days < 3:
            logger.info(f"Applying cold-start damping (history_days={history_days})")
            signal_b *= 0.5

        return round(float(np.clip(signal_b, 0.0, 1.0)), 4)


BASELINE_WINDOW_DAYS = 14


def department_for(db, user_id: str) -> Optional[str]:
    """Resolve department via the users table (event user ids look like 'alice_chen' -> alice.chen@...)."""
    from sqlalchemy import or_, func
    from app.models.user import User, Department
    local = user_id.replace("_", ".").lower()
    user = (db.query(User)
            .filter(or_(func.lower(User.email).like(f"{local}@%"), func.lower(User.email) == user_id.lower()))
            .first())
    if not user or not user.department_id:
        return None
    dept = db.query(Department).filter(Department.id == user.department_id).first()
    return dept.name if dept else None


def recompute_baseline(db, user_id: str):
    """Rebuild a user's 14-day baseline from their recorded events and persist it.
    'current' holds the most recent day so the UI can compare today against normal."""
    from app.models.event import NormalizedEvent
    from app.models.baseline import UserBaseline
    from app.services.user_explainer import build_daily_features

    events = db.query(NormalizedEvent).filter(NormalizedEvent.user_id == user_id).all()
    daily = build_daily_features(events)
    if not daily:
        return None

    days = sorted(daily)[-BASELINE_WINDOW_DAYS:]
    history, latest = days[:-1] or days, daily[days[-1]]
    stats = BaselineService().compute_baseline_stats([daily[d] for d in history])
    dims = {m: {**s, "current": latest.get(m, 0)} for m, s in stats["dimensions"].items()}

    rec = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
    if not rec:
        rec = UserBaseline(user_id=user_id)
        db.add(rec)
    rec.department = department_for(db, user_id)
    rec.history_days = stats["history_days"]
    rec.baseline_dimensions = dims
    rec.updated_at = datetime.utcnow()
    db.commit()
    return rec


def compute_deviation(user_id: str, features: Dict[str, float]) -> float:
    """Signal B for live events: deviation of today's features from the stored baseline."""
    from app.core.database import SessionLocal
    from app.models.baseline import UserBaseline
    db = SessionLocal()
    try:
        rec = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
        if not rec or not rec.history_days:
            return 0.0
        return BaselineService().compute_deviation(features, {"history_days": rec.history_days, "dimensions": rec.baseline_dimensions})
    finally:
        db.close()
