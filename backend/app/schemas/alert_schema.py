from datetime import datetime
from typing import Any, Dict, List, Optional, Union

from pydantic import BaseModel, ConfigDict, Field


class AlertDispatchRequest(BaseModel):
    risk_score_id: int
    user_id: Union[int, str]
    raw_score_r: float = Field(..., description="M4 raw score. 0-1 (x100 internally) or already 0-100.")
    probability_p: Optional[float] = Field(None, ge=0.0, le=1.0)
    explanation: Optional[str] = Field(None, description="M5 SHAP sentence, e.g. 'Off-hours login +35%'")
    shap_values: Optional[Dict[str, float]] = None

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "risk_score_id": 5521,
                "user_id": 45,
                "raw_score_r": 0.92,
                "probability_p": 0.92,
                "explanation": "Off-hours login +35%, Bulk file download +41%",
            }
        }
    )


class AlertDispatchResponse(BaseModel):
    alert_id: Optional[int] = None
    channels_notified: List[str] = []
    escalation_scheduled_at: Optional[datetime] = None
    detail: Optional[str] = None


class AlertAcknowledgeRequest(BaseModel):
    note: Optional[str] = Field(None, max_length=2000)
    acknowledged_by: Optional[int] = Field(None, description="users.id of the acknowledging manager/admin")


class AlertChannelLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    channel: str
    trigger: str
    status: str
    recipient: Optional[str] = None
    error: Optional[str] = None
    created_at: datetime


class AlertResponse(BaseModel):
    """List-view / summary shape."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    incident_case_id: Optional[int] = None
    risk_score_id: int
    channel: str
    sent_at: datetime
    acknowledged_at: Optional[datetime] = None
    acknowledged_by: Optional[int] = None
    user_id: str
    user_name: Optional[str] = None
    department: Optional[str] = None
    risk_percent: float
    probability_p: Optional[float] = None
    severity: str
    explanation: Optional[str] = None
    shap_values: Optional[Dict[str, float]] = None
    acknowledgment_note: Optional[str] = None
    slack_sent_at: Optional[datetime] = None
    escalated_at: Optional[datetime] = None
    status: str = Field("unacknowledged", description="unacknowledged | escalated | acknowledged")


class AlertDetailResponse(AlertResponse):
    risk_score_detail: Optional[Dict[str, Any]] = None
    channel_logs: List[AlertChannelLogResponse] = []
    timeline: List[Dict[str, Any]] = []


class AlertListResponse(BaseModel):
    items: List[AlertResponse]
    total: int


class AlertEscalateResponse(BaseModel):
    count: int
    escalated: List[int]
