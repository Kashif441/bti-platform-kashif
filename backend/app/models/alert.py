"""
app/models/alert.py
Alert + AlertChannelLog models.
Destination: backend/app/models/alert.py
"""

from datetime import datetime
from sqlalchemy import (
    Column, Integer, String, Float, DateTime,
    Text, Enum as SAEnum, ForeignKey, Boolean
)
from sqlalchemy.orm import relationship
import enum

from app.core.database import Base


class AlertChannel(str, enum.Enum):
    email = "email"
    slack = "slack"
    dashboard = "dashboard"


class AlertStatus(str, enum.Enum):
    pending = "pending"
    sent = "sent"
    failed = "failed"
    acknowledged = "acknowledged"


class Alert(Base):
    """Master alert record created when risk crosses a threshold."""
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, nullable=False, index=True)
    incident_id = Column(Integer, nullable=True)          # optional link to incident_cases

    # --- Risk context -------------------------------------------------------
    signal_a = Column(Float, nullable=False)              # snapshot of signal at dispatch
    risk_score = Column(Float, nullable=True)             # display score (0-100) for frontend
    risk_band = Column(String, nullable=False)            # "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"
    message = Column(Text, nullable=True)                 # human-readable alert body

    # --- Lifecycle ----------------------------------------------------------
    status = Column(SAEnum(AlertStatus), default=AlertStatus.pending, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    resolved_at = Column(DateTime, nullable=True)

    # --- Relations ----------------------------------------------------------
    channel_logs = relationship("AlertChannelLog", back_populates="alert", cascade="all, delete-orphan")

    def __repr__(self) -> str:
        return f"<Alert id={self.id} user={self.user_id} band={self.risk_band} status={self.status}>"


class AlertChannelLog(Base):
    """One row per notification channel attempted for a given Alert."""
    __tablename__ = "alert_channel_log"

    id = Column(Integer, primary_key=True, index=True)
    alert_id = Column(Integer, ForeignKey("alerts.id"), nullable=False, index=True)

    channel = Column(SAEnum(AlertChannel), nullable=False)
    recipient = Column(String, nullable=True)             # email address or Slack channel
    success = Column(Boolean, default=False, nullable=False)
    error_message = Column(Text, nullable=True)
    attempted_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    # --- Relations ----------------------------------------------------------
    alert = relationship("Alert", back_populates="channel_logs")

    def __repr__(self) -> str:
        return (
            f"<AlertChannelLog alert={self.alert_id} "
            f"channel={self.channel} success={self.success}>"
        )
