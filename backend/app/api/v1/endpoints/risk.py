"""
app/api/v1/endpoints/risk.py
M4 Risk Score Computation Endpoint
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

    Fuses Signal A (ML anomaly), Signal B (baseline deviation),
    Signal C (context indicators), Signal D (asset tier) into
    composite risk score R = 0.40·A + 0.35·B + 0.15·C + 0.10·D.

    Worked example from sprint plan:
        A=0.92, B=0.85, C=0.70 (3/5 indicators), D=1.0 (TIER1)
        R = 0.40×0.92 + 0.35×0.85 + 0.15×0.70 + 0.10×1.0
        R = 0.368 + 0.2975 + 0.105 + 0.10 = 0.8705 → CRITICAL ✅
    """
    # Build context dict from payload boolean fields
    context = {key: getattr(payload, key, False) for key in CONTEXT_INDICATORS}

    # Compute each signal
    signal_c = compute_context_score(context)
    signal_d = asset_tier_to_signal_d(payload.asset_tier)
    raw_score_r = fuse_signals(payload.signal_a, payload.signal_b, signal_c, signal_d)
    risk_band = classify_band(raw_score_r)
    computed_at = datetime.utcnow()

    # Persist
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
        "Risk computed: user=%s A=%.4f B=%.4f C=%.4f D=%.4f R=%.4f band=%s",
        payload.user_id, payload.signal_a, payload.signal_b,
        signal_c, signal_d, raw_score_r, risk_band,
    )

    return RiskComputeResponse(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        signal_b=payload.signal_b,
        signal_c=signal_c,
        signal_d=signal_d,
        raw_score_r=raw_score_r,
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