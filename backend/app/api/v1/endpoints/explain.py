"""
app/api/v1/endpoints/explain.py
M5 Explainability Endpoints — SHAP feature attributions and MITRE ATT&CK mapping.
"""
import logging
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.explain import EventExplanation
from app.schemas.explain import (
    EventExplainRequest,
    EventExplainResponse,
    MitreSummaryResponse,
)
from app.services.shap_explainer import explain_isolation_forest, FEATURE_NAMES
from app.services.mitre_mapper import map_top_features_to_ttps
from app.services.explanation_formatter import generate_plain_language_summary

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Explainability — M5"])


@router.post("/event", response_model=EventExplainResponse, status_code=status.HTTP_201_CREATED)
def explain_event(
    payload: EventExplainRequest,
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/explain/event
    Triggered when display_score >= 60.
    Computes SHAP values, generates plain-language narrative, maps MITRE TTPs, and persists.
    """
    # 1. Format feature vector for SHAP
    vec = [payload.features.get(f, 0.0) for f in FEATURE_NAMES]

    # 2. Compute SHAP Top-5
    explanation = explain_isolation_forest(vec)
    top_reasons = explanation.get("top_features", [])

    # Enrich with observed values
    for r in top_reasons:
        r["observed_value"] = payload.features.get(r["feature"])

    # 3. Generate plain language executive summary
    summary = generate_plain_language_summary(
        user_id=payload.user_id,
        display_score=payload.display_score,
        risk_band=payload.risk_band,
        top_features=top_reasons
    )

    # 4. Map to MITRE ATT&CK TTPs
    ttps = map_top_features_to_ttps(top_reasons)

    # 5. Persist
    record = EventExplanation(
        risk_score_id=payload.risk_score_id,
        user_id=payload.user_id,
        plain_language_summary=summary,
        top_reasons=top_reasons,
        mitre_ttps=ttps
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info(f"Generated explanation for user {payload.user_id} (RiskScore #{payload.risk_score_id})")

    return EventExplainResponse(
        risk_score_id=record.risk_score_id,
        user_id=record.user_id,
        plain_language_summary=record.plain_language_summary,
        top_reasons=record.top_reasons,
        mitre_ttps=record.mitre_ttps,
        created_at=record.created_at
    )


@router.get("/{risk_score_id}", response_model=EventExplainResponse)
def get_explanation(
    risk_score_id: int,
    db: Session = Depends(get_db)
):
    record = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No explanation found for risk score #{risk_score_id}"
        )
    return record


@router.get("/{risk_score_id}/mitre", response_model=MitreSummaryResponse)
def get_mitre_mapping(
    risk_score_id: int,
    db: Session = Depends(get_db)
):
    record = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No MITRE mapping found for risk score #{risk_score_id}"
        )
    return MitreSummaryResponse(
        risk_score_id=record.risk_score_id,
        user_id=record.user_id,
        mitre_ttps=record.mitre_ttps
    )
