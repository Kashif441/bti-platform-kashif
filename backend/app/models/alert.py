from sqlalchemy import Column, DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.core.database import Base

# Imported so SQLAlchemy can resolve the ForeignKey targets below.
from app.models import incident as _incident  # noqa: F401
from app.models import risk as _risk  # noqa: F401
from app.models import user as _user  # noqa: F401


class Alert(Base):
    """M6 - one row per raised alert (a risk score that crossed the danger threshold)."""
    __tablename__ = "alerts"

    id               = Column(Integer, primary_key=True, index=True)
    incident_case_id = Column(Integer, ForeignKey("incident_cases.id"), nullable=True)
    risk_score_id    = Column(Integer, ForeignKey("risk_scores.id"), nullable=False, index=True)
    channel          = Column(String(16), nullable=False, default="email")  # primary channel: email | slack
    sent_at          = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
    acknowledged_at  = Column(DateTime(timezone=True), nullable=True)
    acknowledged_by  = Column(Integer, ForeignKey("users.id"), nullable=True)

    # Denormalised context so the inbox does not need heavy joins
    user_id          = Column(String(64), nullable=False, index=True)
    department       = Column(String(100), nullable=True, index=True)
    risk_percent     = Column(Float, nullable=False)          # risk on a 0-100 scale
    probability_p    = Column(Float, nullable=True)           # sigmoid probability (M4.2)
    severity         = Column(String(16), nullable=False)     # high | critical
    explanation      = Column(Text, nullable=True)            # SHAP summary sentence(s) from M5
    shap_values      = Column(JSON, nullable=True)            # {"off_hours_login": 0.35, ...}
    acknowledgment_note = Column(Text, nullable=True)

    # Escalation state
    slack_sent_at    = Column(DateTime(timezone=True), nullable=True)  # Slack delivered successfully
    escalated_at     = Column(DateTime(timezone=True), nullable=True)  # escalation attempt processed (any outcome)

    channel_logs = relationship(
        "AlertChannelLog", back_populates="alert", cascade="all, delete-orphan", order_by="AlertChannelLog.id"
    )


class AlertChannelLog(Base):
    """M6 - one row per delivery attempt on a channel (email / slack)."""
    __tablename__ = "alert_channel_log"

    id         = Column(Integer, primary_key=True, index=True)
    alert_id   = Column(Integer, ForeignKey("alerts.id", ondelete="CASCADE"), nullable=False, index=True)
    channel    = Column(String(16), nullable=False)             # email | slack
    trigger    = Column(String(24), nullable=False)             # threshold | escalation
    status     = Column(String(16), nullable=False)             # sent | failed | skipped
    recipient  = Column(String(255), nullable=True)
    error      = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    alert = relationship("Alert", back_populates="channel_logs")
