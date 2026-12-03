import logging
from datetime import datetime, timedelta
from app.core.database import SessionLocal
from app.models.alert import Alert, AlertStatus
from app.services.alert_dispatcher import AlertDispatcher

logger = logging.getLogger(__name__)
SLA_MINUTES = 10

def check_and_escalate_alerts() -> None:
    db = SessionLocal()
    try:
        cutoff_time = datetime.utcnow() - timedelta(minutes=SLA_MINUTES)
        overdue = (
            db.query(Alert)
            .filter(
                Alert.status == AlertStatus.pending,
                Alert.risk_band.in_(["HIGH", "CRITICAL"]),
                Alert.created_at <= cutoff_time,
            )
            .all()
        )

        if overdue:
            logger.warning("[Escalation] %d alert(s) past %d-min SLA - escalating.", len(overdue), SLA_MINUTES)

        dispatcher = AlertDispatcher(db)
        for alert in overdue:
            logger.warning("[Escalation] Alert id=%d user=%s band=%s - created=%s", alert.id, alert.user_id, alert.risk_band, alert.created_at)
            dispatcher.dispatch(
                user_id=alert.user_id,
                signal_a=alert.signal_a,
                incident_id=alert.incident_id,
            )
            alert.message = f"{alert.message or ''} | ESCALATED at {datetime.utcnow()}"
            alert.status = AlertStatus.sent  # mark escalated so it isn't re-processed every cycle
            db.add(alert)

        if overdue:
            db.commit()
            logger.info("[Escalation] Escalated %d alert(s).", len(overdue))
    except Exception as exc:
        logger.error("[Escalation] Worker error: %s", exc)
    finally:
        db.close()
