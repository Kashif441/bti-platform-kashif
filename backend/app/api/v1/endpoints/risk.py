"""
app/api/v1/endpoints/risk.py
M4 & M4.2 Risk Score Computation Endpoint
"""
import logging
from datetime import datetime
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.risk import RiskScore
from app.schemas.risk import RiskComputeRequest, RiskComputeResponse
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    sigmoid_transform,
    to_display_score,
    classify_band,
    asset_tier_to_signal_d,
    CONTEXT_INDICATORS,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Risk Engine — M4"])


@router.post("/compute", response_model=RiskComputeResponse, status_code=status.HTTP_200_OK)
def compute_risk(
    payload: RiskComputeRequest,
    db: Session = Depends(get_db),
) -> RiskComputeResponse:
    """
    POST /api/v1/risk/compute

    Fuses Signal A, Signal B, Signal C, Signal D into raw composite score R.
    Transforms R via Sigmoid into calibrated probability P, computes 0-100 display_score,
    and assigns categorical risk band.
    """
    # 1. Build context dict from payload boolean fields
    context = {key: getattr(payload, key, False) for key in CONTEXT_INDICATORS}

    # 2. Compute signals
    signal_c = compute_context_score(context)
    signal_d = asset_tier_to_signal_d(payload.asset_tier)
    raw_score_r = fuse_signals(payload.signal_a, payload.signal_b, signal_c, signal_d)

    # 3. M4.2 Sigmoid calibration & 0-100 display score
    probability_p = sigmoid_transform(raw_score_r)
    display_score = to_display_score(probability_p)
    risk_band = classify_band(display_score)
    computed_at = datetime.utcnow()

    # 4. Persist to DB
    record = RiskScore(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        signal_b=payload.signal_b,
        signal_c=signal_c,
        signal_d=signal_d,
        raw_score_r=raw_score_r,
        risk_band=risk_band,
        context_snapshot=context,
        computed_at=computed_at,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info(
        "Risk computed: user=%s R=%.4f P=%.4f score=%d band=%s",
        payload.user_id, raw_score_r, probability_p, display_score, risk_band,
    )

    return RiskComputeResponse(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        signal_b=payload.signal_b,
        signal_c=signal_c,
        signal_d=signal_d,
        raw_score_r=raw_score_r,
        probability_p=probability_p,
        display_score=display_score,
        risk_band=risk_band,
        computed_at=computed_at,
    )


@router.get("/scores/{user_id}", status_code=status.HTTP_200_OK)
def get_risk_scores(user_id: str, limit: int = 50, db: Session = Depends(get_db)):
    """GET /api/v1/risk/scores/{user_id} — latest risk score records for a user."""
    records = (
        db.query(RiskScore)
        .filter(RiskScore.user_id == user_id)
        .order_by(RiskScore.computed_at.desc())
        .limit(limit)
        .all()
    )
    if not records:
        raise HTTPException(404, f"No risk scores found for user '{user_id}'")
    return records


from app.models.audit import AuditLog
from app.services.risk_engine import get_current_weights, set_current_weights
from app.schemas.risk import RiskWeightsUpdate


@router.get("/weights")
def get_weights():
    """Returns currently active risk fusion weights."""
    return get_current_weights()


@router.put("/weights")
def update_weights(
    weights: RiskWeightsUpdate,
    db: Session = Depends(get_db)
):
    """
    Admin: Update α, β, γ, δ weights.
    Validation requires alpha + beta + gamma + delta == 1.0.
    Writes change event to audit_log.
    """
    old_weights = get_current_weights()
    new_weights = {
        "alpha": weights.alpha,
        "beta":  weights.beta,
        "gamma": weights.gamma,
        "delta": weights.delta
    }

    # Update in memory / service
    set_current_weights(new_weights)

    # Write audit log entry
    audit_entry = AuditLog(
        user_id=1,  # Admin user ID or token context
        action="UPDATE_RISK_WEIGHTS",
        entity_type="SYSTEM_CONFIG",
        entity_id=1,
        details={
            "old_weights": old_weights,
            "new_weights": new_weights
        }
    )
    db.add(audit_entry)
    db.commit()

    return {
        "status": "updated",
        "sum_check": round(sum(new_weights.values()), 4),
        "weights": new_weights
    }


@router.get("/scores/{user_id}/latest", response_model=RiskComputeResponse)
def get_user_latest_risk(
    user_id: str,
    db: Session = Depends(get_db)
):
    """Returns the most recent risk score for a specific user."""
    score = db.query(RiskScore)\
        .filter(RiskScore.user_id == user_id)\
        .order_by(RiskScore.computed_at.desc())\
        .first()
    if not score:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No risk scores recorded for user {user_id}"
        )
    return score


@router.get("/scores/{user_id}/trend")
def get_user_risk_trend(
    user_id: str,
    days: int = 7,
    db: Session = Depends(get_db)
):
    """
    Returns time-series data for UBA dashboard charts.
    """
    scores = db.query(RiskScore)\
        .filter(RiskScore.user_id == user_id)\
        .order_by(RiskScore.computed_at.asc())\
        .limit(100)\
        .all()

    return {
        "user_id": user_id,
        "timeline": [
            {
                "timestamp": s.computed_at.isoformat(),
                "display_score": s.display_score,
                "raw_score_r": s.raw_score_r,
                "risk_band": s.risk_band
            }
            for s in scores
        ]
    }
