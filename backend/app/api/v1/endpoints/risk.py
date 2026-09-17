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
