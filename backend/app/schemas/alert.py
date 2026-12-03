"""
app/schemas/alert.py
Pydantic schemas for the Alerting & Notification API.
Destination: backend/app/schemas/alert.py
"""

from datetime import datetime
from typing import Optional, List, Any
from pydantic import BaseModel, Field, EmailStr


# ─────────────────────────────────────────────────────────────────────────────
# Request
# ─────────────────────────────────────────────────────────────────────────────

class AlertDispatchRequest(BaseModel):
    """Payload for POST /api/v1/alerts/dispatch"""

    user_id: str = Field(..., description="User whose anomaly triggered this alert")
    signal_a: float = Field(..., ge=0.0, le=1.0, description="Current fused anomaly score")
    incident_id: Optional[int] = Field(None, description="Optional linked incident case ID")

    # Optional overrides - if omitted, dispatcher uses env-configured defaults
    email_recipient: Optional[str] = Field(
        None, description="Override email recipient (e.g. SOC analyst address)"
    )
    slack_channel: Optional[str] = Field(
        None, description="Override Slack channel (e.g. '#soc-alerts')"
    )

    class Config:
        json_schema_extra = {
            "example": {
                "user_id": "U123",
                "signal_a": 0.87,
                "incident_id": 42,
                "email_recipient": "soc@example.com",
                "slack_channel": "#soc-alerts",
            }
        }


# ─────────────────────────────────────────────────────────────────────────────
# Response
# ─────────────────────────────────────────────────────────────────────────────

class ChannelLogOut(BaseModel):
    channel: str
    recipient: Optional[str]
    success: bool
    error_message: Optional[str]
    attempted_at: datetime

    class Config:
        from_attributes = True


class AlertDispatchResponse(BaseModel):
    alert_id: int
    user_id: str
    risk_band: str
    channels_attempted: int
    channels_succeeded: int
    logs: List[ChannelLogOut]

    class Config:
        from_attributes = True


class AlertOut(BaseModel):
    id: int
    user_id: str
    incident_id: Optional[int] = None
    signal_a: float
    risk_band: str
    message: Optional[str] = None
    status: Any = "pending"
    created_at: Optional[datetime] = None
    resolved_at: Optional[datetime] = None

    class Config:
        from_attributes = True
        use_enum_values = True
