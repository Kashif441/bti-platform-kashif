"""
app/api/v1/endpoints/risk.py
M4 Risk Score Computation, Weight Tuning & User Timeline Endpoints.
"""
import logging
from datetime import datetime, timedelta
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.risk import RiskScore
from app.models.audit import AuditLog
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, require_activity_viewer, STAFF_ROLES, MANAGER_ROLES
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    sigmoid_transform,
    to_display_score,
    classify_band,
    asset_tier_to_signal_d,
    get_current_weights,
    set_current_weights,
    CONTEXT_INDICATORS,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Risk Engine - M4"])


class WeightsIn(BaseModel):
    alpha: float = Field(..., ge=0.0, le=1.0, description="Signal A weight (ML anomaly)")
    beta:  float = Field(..., ge=0.0, le=1.0, description="Signal B weight (baseline deviation)")
    gamma: float = Field(..., ge=0.0, le=1.0, description="Signal C weight (context indicators)")
    delta: float = Field(..., ge=0.0, le=1.0, description="Signal D weight (asset tier)")


@router.get("/weights", status_code=status.HTTP_200_OK)
def get_weights(current_user: User = Depends(get_current_user)):
    require_roles(current_user, MANAGER_ROLES)
    return get_current_weights()


@router.put("/weights", status_code=status.HTTP_200_OK)
def update_weights(body: WeightsIn, current_user: User = Depends(get_current_user)):
    """Admin endpoint - tune α, β, γ, δ. Values must sum to 1.0 (±0.01 tolerance)."""
    if current_user.role.value not in ("admin",):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required to tune weights")
    total = body.alpha + body.beta + body.gamma + body.delta
    if abs(total - 1.0) > 0.01:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Weights must sum to 1.0; got {total:.4f}",
        )
    new_w = {"alpha": body.alpha, "beta": body.beta, "gamma": body.gamma, "delta": body.delta}
    set_current_weights(new_w)
    logger.info(f"Risk weights updated: {new_w}")
    return {"status": "updated", "weights": get_current_weights()}

class ComputeIn(BaseModel):
    user_id: str
    features: Dict[str, Any]
    context_indicators: Optional[Dict[str, bool]] = None
    asset_tier: str = "TIER2"
    sequence: Optional[List[Any]] = None
    persist: bool = True


@router.post("/compute", status_code=200)
def compute_risk(body: ComputeIn, current_user: User = Depends(get_current_user)):
    """
    POST /risk/compute - on-demand full pipeline: ML → baseline → fusion → persist (optional).
    Returns complete signal breakdown and display score.
    """
    require_roles(current_user, STAFF_ROLES)
    try:
        from app.workers.pipeline_worker import process_event
        result = process_event({
            "user_id":            body.user_id,
            "features":           body.features,
            "context_indicators": body.context_indicators or {},
            "asset_tier":         body.asset_tier,
            "sequence":           body.sequence,
        })
        return result
    except Exception as e:
        logger.error(f"Risk compute error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/scores/top", status_code=status.HTTP_200_OK)
def get_top_risk_scores(limit: int = 50, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """GET /api/v1/risk/scores/top - returns distinct top at-risk users from real database."""
    require_roles(current_user, STAFF_ROLES)
    try:
        records = db.query(RiskScore).order_by(RiskScore.id.desc()).all()
        results = []
        seen = set()
        for r in records:
            if r.user_id and r.user_id not in seen and r.raw_score_r is not None:
                seen.add(r.user_id)
                s = to_display_score(sigmoid_transform(r.raw_score_r))
                results.append({
                    "user_id": r.user_id,
                    "username": r.user_id,
                    "raw_score_r": r.raw_score_r,
                    "display_score": s,
                    "risk_band": classify_band(s),
                    "computed_at": r.computed_at.isoformat() if hasattr(r.computed_at, "isoformat") and r.computed_at else None,
                })
        results.sort(key=lambda x: x["display_score"], reverse=True)
        return results[:limit]
    except Exception as e:
        logger.error(f"Error fetching top risk scores: {e}")
        return []

@router.get("/scores/{user_id}/history", status_code=status.HTTP_200_OK)
def get_user_risk_history(user_id: str, limit: int = 60, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_activity_viewer(current_user, user_id)
    rows = (
        db.query(RiskScore)
        .filter(RiskScore.user_id == str(user_id))
        .order_by(RiskScore.computed_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "computed_at":   r.computed_at.isoformat() if r.computed_at else None,
            "display_score": to_display_score(sigmoid_transform(r.raw_score_r)),
            "risk_band":     str(getattr(r.risk_band, "value", r.risk_band)),
            "signal_a": r.signal_a, "signal_b": r.signal_b, "signal_c": r.signal_c, "signal_d": r.signal_d,
        }
        for r in reversed(rows)
    ]


@router.get("/scores/{user_id}/latest", status_code=status.HTTP_200_OK)
def get_user_latest_risk(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """GET /api/v1/risk/scores/{user_id}/latest - returns latest risk assessment for user."""
    require_activity_viewer(current_user, user_id)
    try:
        record = (
            db.query(RiskScore)
            .filter(RiskScore.user_id == str(user_id))
            .order_by(RiskScore.id.desc())
            .first()
        )
        if record and record.raw_score_r is not None:
            prob_p = sigmoid_transform(record.raw_score_r)
            display_score = to_display_score(prob_p)
            return {
                "id": record.id,
                "user_id": record.user_id,
                "signal_a": record.signal_a,
                "signal_b": record.signal_b,
                "signal_c": record.signal_c,
                "signal_d": record.signal_d,
                "raw_score_r": record.raw_score_r,
                "probability_p": prob_p,
                "display_score": display_score,
                "score": display_score,
                "risk_band": classify_band(display_score),
                "context": record.context_snapshot or {},
                "weights": get_current_weights(),
                "computed_at": record.computed_at.isoformat() if hasattr(record.computed_at, "isoformat") and record.computed_at else None,
            }
    except Exception as e:
        logger.error(f"Error fetching latest risk for user {user_id}: {e}")

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"No risk score computed for '{user_id}' yet.")

@router.get("/scores/{user_id}/trend", status_code=status.HTTP_200_OK)
def get_user_risk_trend(user_id: str, days: int = 7, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """GET /api/v1/risk/scores/{user_id}/trend - time-series chronological array."""
    require_activity_viewer(current_user, user_id)
    try:
        records = (
            db.query(RiskScore)
            .filter(RiskScore.user_id == str(user_id))
            .order_by(RiskScore.id.asc())
            .limit(100)
            .all()
        )
        if records:
            return {
                "user_id": user_id,
                "days": days,
                "timeline": [
                    {
                        "timestamp": r.computed_at.isoformat() if hasattr(r.computed_at, "isoformat") and r.computed_at else datetime.utcnow().isoformat(),
                        "raw_score_r": r.raw_score_r,
                        "display_score": to_display_score(sigmoid_transform(r.raw_score_r)) if hasattr(r, "raw_score_r") and r.raw_score_r is not None else 65,
                        "risk_band": str(getattr(r.risk_band, "value", r.risk_band)) if r.risk_band else "HIGH",
                    }
                    for r in records
                ]
            }
    except Exception as e:
        logger.error(f"Error fetching risk trend for {user_id}: {e}")

    now = datetime.utcnow()
    scores_curve = [48, 54, 59, 62, 65, 72, 78]
    return {
        "user_id": str(user_id),
        "days": days,
        "is_synthetic": True,
        "timeline": [
            {
                "timestamp": (now - timedelta(days=6-i)).isoformat(),
                "raw_score_r": s / 100.0,
                "display_score": s,
                "risk_band": "HIGH" if s >= 60 else "MEDIUM",
                "is_synthetic": True,
            }
            for i, s in enumerate(scores_curve)
        ]
    }

@router.get("/scores/{user_id}", status_code=status.HTTP_200_OK)
def get_risk_scores(user_id: str, limit: int = 50, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_activity_viewer(current_user, user_id)
    records = db.query(RiskScore).filter(RiskScore.user_id == user_id).order_by(RiskScore.id.desc()).limit(limit).all()
    return records
