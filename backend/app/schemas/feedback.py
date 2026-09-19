"""
app/schemas/feedback.py
Schemas for Analyst Feedback Loop on ML Anomaly Scoring.
"""
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field, field_validator


class FeedbackSubmitRequest(BaseModel):
    anomaly_score_id: int
    user_id:          str
    verdict:          str = Field(..., description="'true_positive' | 'false_positive'")
    analyst_id:       str = Field("soc_analyst_1", description="Analyst submitting feedback")
    notes:            Optional[str] = None

    @field_validator("verdict")
    @classmethod
    def validate_verdict(cls, v):
        if v.lower() not in ["true_positive", "false_positive"]:
            raise ValueError("verdict must be either 'true_positive' or 'false_positive'")
        return v.lower()


class FeedbackSubmitResponse(BaseModel):
    status:              str
    analyst_feedback_id: int
    verdict:             str
    recorded_at:         datetime


class FeedbackReportResponse(BaseModel):
    total_reviewed:  int
    true_positives:  int
    false_positives: int
    precision:       float
