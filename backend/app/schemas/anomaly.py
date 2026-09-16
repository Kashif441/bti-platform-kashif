"""
app/schemas/anomaly.py
"""
from datetime import datetime
from typing import Dict, Any, List, Optional
from pydantic import BaseModel, Field


class AnomalyPredictRequest(BaseModel):
    user_id: str = Field(..., description="Unique user identifier")
    features: Dict[str, float] = Field(
        ...,
        description="Dictionary of 15 CERT-derived features in training order",
        example={
            "logon_count": 12.0, "logoff_count": 10.0, "after_hours_logons": 2.0,
            "file_copy_count": 5.0, "file_delete_count": 0.0, "usb_connect_count": 1.0,
            "http_upload_bytes": 204800.0, "http_unique_domains": 8.0,
            "email_sent_count": 20.0, "email_recipients_avg": 3.5,
            "email_attachment_count": 2.0, "email_external_ratio": 0.1,
            "device_print_count": 0.0, "session_duration_hrs": 7.5,
            "activity_entropy": 1.8,
        },
    )
    # Optional: 10-step sliding window for LSTM
    sequence: Optional[List[Dict[str, float]]] = Field(
        None,
        description="Optional 10-step window for LSTM. Omit → lstm_score = 0.0"
    )


class AnomalyPredictResponse(BaseModel):
    user_id:    str
    if_score:   float = Field(..., ge=0.0, le=1.0)
    lstm_score: float = Field(..., ge=0.0, le=1.0)
    signal_a:   float = Field(..., ge=0.0, le=1.0, description="max(IF, LSTM)")
    risk_band:  str   = Field(..., description="LOW | MEDIUM | HIGH | CRITICAL")
    scored_at:  datetime

    class Config:
        from_attributes = True


class AnomalyScoreRecord(BaseModel):
    id:               int
    user_id:          str
    if_score:         float
    lstm_score:       float
    signal_a:         float
    feature_snapshot: Optional[Dict[str, Any]]
    scored_at:        datetime

    class Config:
        from_attributes = True