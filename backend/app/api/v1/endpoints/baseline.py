"""
app/api/v1/endpoints/baseline.py
M2 Baseline Management Endpoints - queries real user_baselines table.
"""
import logging
from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.baseline import UserBaseline
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, require_activity_viewer, STAFF_ROLES

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Baseline - M2"])

_COLD_START_DEFAULTS: Dict[str, Any] = {}


class DeviationIn(BaseModel):
    features: Dict[str, Any]


@router.get("/status", status_code=200)
def get_baseline_status(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """List all users and whether they are in cold-start state (< 3 days of data)."""
    require_roles(current_user, STAFF_ROLES)
    try:
        records = db.query(UserBaseline).order_by(UserBaseline.user_id).all()
        return [
            {
                "user_id":     r.user_id,
                "days_of_data": r.history_days,
                "cold_start":  r.history_days < 3,
                "updated_at":  r.updated_at.isoformat() if r.updated_at else None,
            }
            for r in records
        ]
    except Exception as e:
        logger.error(f"Baseline status error: {e}")
        return []


@router.post("/{user_id}/deviation", status_code=200)
def compute_deviation(user_id: str, body: DeviationIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """On-demand Signal B computation: returns baseline deviation score for given feature values."""
    require_activity_viewer(current_user, user_id)
    try:
        from app.workers.pipeline_worker import calculate_baseline_deviation
        signal_b = calculate_baseline_deviation(user_id, body.features)
        record = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
        return {
            "user_id":   user_id,
            "signal_b":  signal_b,
            "cold_start": (record.history_days < 3) if record else True,
        }
    except Exception as e:
        logger.error(f"Deviation compute error for {user_id}: {e}")
        return {"user_id": user_id, "signal_b": 0.0, "cold_start": True, "error": str(e)}


@router.get("/{user_id}/deviation", status_code=200)
def get_deviation_summary(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Returns the stored baseline record summary with deviation dimensions."""
    require_activity_viewer(current_user, user_id)
    try:
        record = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
        if record and record.baseline_dimensions:
            return {
                "user_id":             user_id,
                "days_of_data":        record.history_days,
                "cold_start":          record.history_days < 3,
                "baseline_dimensions": record.baseline_dimensions,
                "updated_at":          record.updated_at.isoformat() if record.updated_at else None,
            }
    except Exception as e:
        logger.error(f"Deviation summary error for {user_id}: {e}")
    return {"user_id": user_id, "days_of_data": 0, "cold_start": True, "baseline_dimensions": _COLD_START_DEFAULTS}


@router.get("/{user_id}", status_code=200)
def get_baseline(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Returns learned baseline for a user, or cold-start defaults if not yet profiled."""
    require_activity_viewer(current_user, user_id)
    try:
        record = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
        if record and record.baseline_dimensions:
            return {
                "user_id":              record.user_id,
                "baseline_dimensions":  record.baseline_dimensions,
                "days_of_data":         record.history_days,
                "cold_start":           record.history_days < 3,
                "updated_at":           record.updated_at.isoformat() if record.updated_at else None,
            }
    except Exception as e:
        logger.error(f"Baseline lookup error for {user_id}: {e}")

    return {
        "user_id":             user_id,
        "baseline_dimensions": _COLD_START_DEFAULTS,
        "days_of_data":        0,
        "cold_start":          True,
    }


@router.get("/{user_id}/peer-comparison", status_code=200)
def get_peer_comparison(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """
    Compare a user's baseline metrics against department peers.
    Returns per-metric ratio (user_mean / peer_mean) and peer count.
    """
    require_activity_viewer(current_user, user_id)
    try:
        target = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
        if not target or not target.baseline_dimensions:
            return {"user_id": user_id, "peer_count": 0, "comparisons": [], "department": None}

        dept = target.department
        peers = db.query(UserBaseline).filter(
            UserBaseline.department == dept,
            UserBaseline.user_id != user_id,
            UserBaseline.history_days >= 3,
        ).all() if dept else []

        user_dims = target.baseline_dimensions

        # Metrics to compare - map baseline key → display label
        METRICS = {
            "file_ops_count":     "File Operations",
            "device_events":      "USB Events",
            "after_hours_logins": "After-Hours Logins",
            "emails_sent":        "Emails Sent",
            "emails_after_hours": "After-Hours Emails",
        }

        comparisons = []
        for key, label in METRICS.items():
            user_val = float((user_dims.get(key) or {}).get("mean", 0))

            if peers:
                peer_vals = [
                    float((p.baseline_dimensions.get(key) or {}).get("mean", 0))
                    for p in peers
                    if p.baseline_dimensions and key in p.baseline_dimensions
                ]
                peer_mean = sum(peer_vals) / len(peer_vals) if peer_vals else 0.0
            else:
                peer_mean = 0.0

            if peer_mean > 0:
                ratio = round(user_val / peer_mean, 2)
            elif user_val > 0:
                ratio = None  # no peer data to compare against
            else:
                ratio = 1.0

            comparisons.append({
                "metric":     key,
                "label":      label,
                "user_mean":  round(user_val, 2),
                "peer_mean":  round(peer_mean, 2),
                "ratio":      ratio,   # >1 means user is above peer average
            })

        return {
            "user_id":    user_id,
            "department": dept,
            "peer_count": len(peers),
            "comparisons": comparisons,
        }

    except Exception as e:
        logger.error("Peer comparison error for %s: %s", user_id, e)
        return {"user_id": user_id, "peer_count": 0, "comparisons": [], "department": None}


@router.post("/{user_id}/reset", status_code=200)
def reset_baseline(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_roles(current_user, STAFF_ROLES)
    try:
        record = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
        if record:
            db.delete(record)
            db.commit()
    except Exception as e:
        logger.error(f"Baseline reset error for {user_id}: {e}")
    return {"user_id": user_id, "message": "Baseline cleared - will rebuild from next events."}
