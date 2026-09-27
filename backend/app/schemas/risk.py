"""
backend/app/schemas/risk.py
Pydantic schemas for Risk Engine APIs.
"""
from datetime import datetime
from typing import Dict, Any, Optional
from pydantic import BaseModel, Field, field_validator


class RiskComputeRequest(BaseModel):
    user_id:  str   = Field(..., description="User to score")
    signal_a: float = Field(..., ge=0.0, le=1.0, description="ML anomaly score from /anomaly/predict")
    signal_b: float = Field(..., ge=0.0, le=1.0, description="Baseline deviation score from BaselineService")
    asset_tier: str = Field("TIER3", description="TIER1 | TIER2 | TIER3")

    # Context indicators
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
    user_id:       str
    signal_a:      float
    signal_b:      float
    signal_c:      float
    signal_d:      float
    raw_score_r:   float
    probability_p: float
    display_score: int
    risk_band:     str
    computed_at:   datetime

    class Config:
        from_attributes = True


class RiskWeightsUpdate(BaseModel):
    alpha: float = Field(..., ge=0.0, le=1.0, description="Weight for Signal A (ML)")
    beta:  float = Field(..., ge=0.0, le=1.0, description="Weight for Signal B (Baseline)")
    gamma: float = Field(..., ge=0.0, le=1.0, description="Weight for Signal C (Context)")
    delta: float = Field(..., ge=0.0, le=1.0, description="Weight for Signal D (Asset)")

    @field_validator("delta")
    @classmethod
    def validate_sum(cls, v, values):
        data = values.data
        total = round(data.get("alpha", 0) + data.get("beta", 0) + data.get("gamma", 0) + v, 4)
        if total != 1.0:
            raise ValueError(f"Sum of weights must equal 1.0 (got {total})")
        return v
