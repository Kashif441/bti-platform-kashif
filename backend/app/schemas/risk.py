"""
app/schemas/risk.py
"""
from datetime import datetime
from typing import Dict, Optional
from pydantic import BaseModel, Field


class RiskComputeRequest(BaseModel):
    user_id:  str   = Field(..., description="User to score")
    signal_a: float = Field(..., ge=0.0, le=1.0, description="ML anomaly score from /anomaly/predict")
    signal_b: float = Field(..., ge=0.0, le=1.0, description="Baseline deviation score from BaselineService")
    asset_tier: str = Field("TIER3", description="TIER1 | TIER2 | TIER3")

    # Context indicators (all default False → safe for missing context)
    is_privileged_user:          bool = False
    is_termination_period:       bool = False
    has_policy_violation_flag:   bool = False
    is_after_hours_access:       bool = False
    has_recent_data_exfil_alert: bool = False

    class Config:
        json_schema_extra = {
            "example": {
                "user_id": "U123",
                "signal_a": 0.92,
                "signal_b": 0.85,
                "asset_tier": "TIER1",
                "is_privileged_user": True,
                "is_termination_period": True,
                "has_policy_violation_flag": False,
                "is_after_hours_access": True,
                "has_recent_data_exfil_alert": False,
            }
        }


class RiskComputeResponse(BaseModel):
    user_id:     str
    signal_a:    float
    signal_b:    float
    signal_c:    float
    signal_d:    float
    raw_score_r: float
    risk_band:   str
    computed_at: datetime

    class Config:
        from_attributes = True