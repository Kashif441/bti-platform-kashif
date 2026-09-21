import math
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from sqlalchemy import func
from app.models.baseline import UserBaseline
from app.models.event import NormalizedEvent

def compute_baseline_for_user(db: Session, user_id: str):
    """Computes a 14-day rolling baseline for a user based on NormalizedEvents."""
    cutoff_time = datetime.utcnow() - timedelta(days=14)
    
    events = db.query(NormalizedEvent).filter(
        NormalizedEvent.user_id == int(user_id),
        NormalizedEvent.event_time >= cutoff_time
    ).all()
    
    if not events:
        return None
        
    # Example logic to compute daily file access count, etc.
    # In a real app this would use pandas or complex SQL groupings.
    # For this Sprint, we mock the statistical derivation based on the events.
    
    # Calculate days active
    dates_active = set([e.event_time.date() for e in events])
    history_days = len(dates_active)
    
    file_events = [e for e in events if e.event_type in ["file_access", "download"]]
    file_counts_per_day = {}
    for e in file_events:
        d = e.event_time.date()
        file_counts_per_day[d] = file_counts_per_day.get(d, 0) + 1
        
    avg_file_access = sum(file_counts_per_day.values()) / max(history_days, 1)
    # Mock stddev
    variance = sum((count - avg_file_access) ** 2 for count in file_counts_per_day.values()) / max(history_days, 1)
    stddev_file_access = math.sqrt(variance)

    # Convert avg_file_access and stddev_file_access into JSONB struct
    dimensions = {
        "file_access": {
            "mean": avg_file_access,
            "stddev": max(stddev_file_access, 1.0) # avoid division by zero
        },
        "login_time": {
            "mean": 8.5, # 8:30 AM mock
            "stddev": 1.5 
        },
        "session_duration_min": {
            "mean": 240.0,
            "stddev": 30.0
        }
    }
    
    baseline = db.query(UserBaseline).filter(UserBaseline.user_id == str(user_id)).first()
    if not baseline:
        baseline = UserBaseline(
            user_id=str(user_id),
            department="Unknown",
            history_days=history_days,
            baseline_dimensions=dimensions
        )
        db.add(baseline)
    else:
        baseline.history_days = history_days
        baseline.baseline_dimensions = dimensions
        
    db.commit()
    db.refresh(baseline)
    return baseline

def compute_deviation(baseline: UserBaseline, current_metrics: dict) -> dict:
    cold_start = baseline.history_days < 14
    z_scores = {}
    max_z = 0.0
    
    for feature, values in current_metrics.items():
        if feature in baseline.baseline_dimensions:
            mean = baseline.baseline_dimensions[feature]["mean"]
            stddev = baseline.baseline_dimensions[feature]["stddev"]
            z = abs(values - mean) / stddev
            z_scores[feature] = z
            max_z = max(max_z, z)
            
    signal_b = min(1.0, max_z / 4.0)
    
    return {
        "signal_b": signal_b,
        "z_scores": z_scores,
        "cold_start": cold_start
    }
