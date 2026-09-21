"""
app/services/alert_dispatcher.py (Enhanced with auto-incident creation)
"""
import logging
from datetime import datetime
from sqlalchemy.orm import Session

from app.models.alert import Alert
from app.models.incident import IncidentCase
from app.services.email_service import send_alert_email
from app.services.slack_service import send_slack_alert

logger = logging.getLogger(__name__)


def auto_create_incident(db: Session, alert: Alert) -> IncidentCase:
    """
    Automatically creates an incident case when an alert reaches HIGH or CRITICAL severity.
    """
    case_num = f"INC-{datetime.utcnow().strftime('%Y%m%d')}-{alert.id:04d}"
    incident = IncidentCase(
        case_number=case_num,
        user_id=alert.user_id,
        severity=alert.severity,
        status="open",
        risk_score=alert.risk_score,
        summary=f"Automated incident opened from Alert #{alert.id} ({alert.title}). Risk score: {alert.risk_score}."
    )
    db.add(incident)
    db.commit()
    db.refresh(incident)
    logger.info(f"Auto-created Incident Case #{case_num} for user {alert.user_id}")
    return incident


def dispatch_alert(
    db: Session,
    user_id: int,
    display_score: int,
    risk_band: str,
    event_id: int = None,
    event_summary: str = "High risk behavioral anomaly detected."
) -> Alert:
    """
    M6 Dispatch Rules:
      - score < 40  -> No alert
      - 40 <= score < 60 -> LOW alert (Slack/log only)
      - 60 <= score < 80 -> HIGH alert (Email + Slack) + Auto-Incident Case
      - score >= 80 -> CRITICAL alert (Email + Slack) + Auto-Incident Case + Auto-Suspension Timer
    """
    if display_score < 40:
        logger.info(f"Score {display_score} below alert threshold (40); no alert dispatched.")
        return None

    severity = risk_band.upper()
    title = f"BTI {severity} Threat Alert: User #{user_id}"

    alert = Alert(
        user_id=user_id,
        event_id=event_id,
        severity=severity,
        risk_score=display_score,
        title=title,
        description=f"{event_summary} Display score: {display_score}/100.",
        status="pending"
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)

    # Multi-channel notification
    channels = []
    if display_score >= 40:
        send_slack_alert(channel="#sec-ops", alert_data=alert)
        channels.append("slack")

    if display_score >= 60:
        send_alert_email(to="soc-leads@company.com", alert_data=alert)
        channels.append("email")

    alert.channels_sent = channels
    alert.sent_at = datetime.utcnow()
    db.commit()

    # Auto-create incident if risk >= 60
    if display_score >= 60:
        auto_create_incident(db, alert)

    return alert
