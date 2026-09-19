"""
app/schemas/explain.py
Schemas for M5 Explainability & MITRE ATT&CK Endpoints.
"""
from datetime import datetime
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field


class FeatureAttribution(BaseModel):
    feature:        str
    shap_value:     float
    direction:      str   # "increased_risk" | "reduced_risk"
    observed_value: Optional[Any] = None


class MitreTtp(BaseModel):
    technique_id:   str
    technique_name: str
    tactic:         str
    description:    str


class EventExplainRequest(BaseModel):
    risk_score_id:  int
    user_id:        str
    display_score:  int = Field(..., ge=0, le=100)
    risk_band:      str
    features:       Dict[str, float]


class EventExplainResponse(BaseModel):
    risk_score_id:          int
    user_id:                str
    plain_language_summary: str
    top_reasons:            List[FeatureAttribution]
    mitre_ttps:             List[MitreTtp]
    created_at:             datetime

    class Config:
        from_attributes = True


class MitreSummaryResponse(BaseModel):
    risk_score_id: int
    user_id:       str
    mitre_ttps:    List[MitreTtp]
