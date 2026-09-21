"""
app/api/v1/endpoints/risk.py
M4 & M4.2 Risk Score Computation, Weight Tuning & User Timeline Endpoints
"""
import logging
from datetime import datetime
from typing import List, Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.risk import RiskScore
from app.models.audit import AuditLog
from app.schemas.risk import RiskComputeRequest, RiskComputeResponse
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
router = APIRouter(tags=["Risk Engine — M4"])


# ── Kashif Day 7 Schema: Weight Tuning ────────────────────────────────────────
class RiskWeightsUpdate(BaseModel):
    alpha: float = Field(..., ge=0.0, le=1.0, description="Signal A weight (IF + LSTM)")
    beta:  float = Field(..., ge=0.0, le=1.0, description="Signal B weight (Baseline deviation)")
    gamma: float = Field(..., ge=0.0, le=1.0, description="Signal C weight (Context score)")
    delta: float = Field(..., ge=0.0, le=1.0, description="Signal D weight (Asset tier)")


# ── Kashif Day 7 Task 1: Weight Tuning & Audit Logging ───────────────────────
@router.get("/weights", status_code=status.HTTP_200_OK)
def get_weights():
    """Returns currently active risk fusion weights."""
    return get_current_weights()


@router.put("/weights", status_code=status.HTTP_200_OK)
def update_weights(
    weights: RiskWeightsUpdate,
    db: Session = Depends(get_db),
):
    """
    Admin: Update alpha, beta, gamma, delta weights.
    Validation requires alpha + beta + gamma + delta == 1.0.
    Writes change event to audit_log table.
    """
    total = round(weights.alpha + weights.beta + weights.gamma + weights.delta, 4)
    if total != 1.0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Risk weights must sum to 1.0 (got {total})"
        )

    old_weights = get_current_weights()
    new_weights = {
        "alpha": weights.alpha,
        "beta":  weights.beta,
        "gamma": weights.gamma,
        "delta": weights.delta,
    }
    set_current_weights(new_weights)

    audit_entry = AuditLog(
        actor="admin",  # Admin actor
        action="UPDATE_RISK_WEIGHTS",
        entity_type="SYSTEM_CONFIG",
        entity_id=1,
        detail={
            "old_weights": old_weights,
            "new_weights": new_weights,
        }
    )
    db.add(audit_entry)
    db.commit()

    return {
        "status": "updated",
        "sum_check": total,
        "weights": new_weights,
    }


# ── Existing: Compute Risk Endpoint ──────────────────────────────────────────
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


# ── Existing: Get Historical Scores ──────────────────────────────────────────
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
        raise HTTPException(status_code=404, detail=f"No risk scores found for user '{user_id}'")
    return records


# ── Kashif Day 7 Task 2: Latest Score & UBA Trend Endpoints ──────────────────
@router.get("/scores/{user_id}/latest", response_model=RiskComputeResponse, status_code=status.HTTP_200_OK)
def get_user_latest_risk(user_id: str, db: Session = Depends(get_db)):
    """GET /api/v1/risk/scores/{user_id}/latest — returns the single latest risk evaluation."""
    record = (
        db.query(RiskScore)
        .filter(RiskScore.user_id == user_id)
        .order_by(RiskScore.computed_at.desc())
        .first()
    )
    if not record:
        raise HTTPException(status_code=404, detail=f"No risk scores found for user '{user_id}'")

    prob_p = sigmoid_transform(record.raw_score_r)
    display_score = to_display_score(prob_p)
    return RiskComputeResponse(
        user_id=record.user_id,
        signal_a=record.signal_a,
        signal_b=record.signal_b,
        signal_c=record.signal_c,
        signal_d=record.signal_d,
        raw_score_r=record.raw_score_r,
        probability_p=prob_p,
        display_score=display_score,
        risk_band=record.risk_band,
        computed_at=record.computed_at,
    )


@router.get("/scores/{user_id}/trend", status_code=status.HTTP_200_OK)
def get_user_risk_trend(user_id: str, days: int = Query(7, ge=1, le=90), db: Session = Depends(get_db)):
    """GET /api/v1/risk/scores/{user_id}/trend — time-series data for UBA dashboard charts."""
    records = (
        db.query(RiskScore)
        .filter(RiskScore.user_id == user_id)
        .order_by(RiskScore.computed_at.asc())
        .limit(100)
        .all()
    )
    return {
        "user_id": user_id,
        "days": days,
        "timeline": [
            {
                "timestamp": r.computed_at.isoformat() if hasattr(r.computed_at, "isoformat") else str(r.computed_at),
                "raw_score_r": r.raw_score_r,
                "display_score": to_display_score(sigmoid_transform(r.raw_score_r)),
                "risk_band": r.risk_band,
            }
            for r in records
        ],
    }
