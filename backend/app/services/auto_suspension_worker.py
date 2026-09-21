"""
app/services/auto_suspension_worker.py
APScheduler job: checks for unacknowledged CRITICAL incidents older than 30 minutes.
If unacked at T+30 min -> automatically suspends the user account and logs to audit_log.
"""
import logging
from datetime import datetime, timedelta
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.incident import IncidentCase
from app.models.user import User
from app.models.audit import AuditLog

logger = logging.getLogger(__name__)


def check_and_apply_auto_suspensions():
    """
    Runs every 60 seconds.
    Finds incidents where:
      - severity == 'CRITICAL'
      - status == 'open' (unacknowledged / not assigned)
      - created_at <= now - 30 minutes
      - user is not already suspended
    """
    db: Session = SessionLocal()
    try:
        cutoff_time = datetime.utcnow() - timedelta(minutes=30)
        unacked_critical_incidents = db.query(IncidentCase)\
            .filter(
                IncidentCase.severity == "CRITICAL",
                IncidentCase.status == "open",
                IncidentCase.created_at <= cutoff_time
            ).all()

        for inc in unacked_critical_incidents:
            user = db.query(User).filter(User.id == inc.user_id).first()
            if user and not user.is_suspended:
                user.is_suspended = True
                user.suspended_at = datetime.utcnow()

                audit = AuditLog(
                    user_id=int(user.id),
                    action="USER_AUTO_SUSPENDED_SLA",
                    entity_type="USER",
                    entity_id=int(user.id),
                    details={
                        "incident_id": inc.id,
                        "case_number": inc.case_number,
                        "risk_score": inc.risk_score,
                        "reason": "Critical threat incident unacknowledged after 30 minutes SLA"
                    }
                )
                db.add(audit)
                inc.summary = (inc.summary or "") + f" [AUTO-ACTION: User suspended at {datetime.utcnow()} due to 30-min SLA breach]"
                db.commit()
                logger.warning(f"AUTO-SUSPENDED user {user.id} due to unacked Critical incident {inc.case_number}")

    except Exception as e:
        logger.error(f"Error in check_and_apply_auto_suspensions: {e}")
        db.rollback()
    finally:
        db.close()
