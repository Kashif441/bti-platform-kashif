import logging
from datetime import datetime, timedelta
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.incident import IncidentCase
from app.models.user import User
from app.models.audit import AuditLog

logger = logging.getLogger(__name__)

def check_and_apply_auto_suspensions():
    db: Session = SessionLocal()
    try:
        cutoff_time = datetime.utcnow() - timedelta(minutes=30)
        unacked_critical_incidents = (
            db.query(IncidentCase)
            .filter(
                IncidentCase.severity == "CRITICAL",
                IncidentCase.status == "open",
                IncidentCase.created_at <= cutoff_time,
            )
            .all()
        )

        for inc in unacked_critical_incidents:
            user = None
            try:
                user = db.query(User).filter(User.id == int(inc.user_id)).first()
            except (ValueError, TypeError):
                user = db.query(User).filter((User.email == inc.user_id) | (User.username == inc.user_id)).first()

            if user and not getattr(user, "is_suspended", False):
                user.is_suspended = True
                user.suspended_at = datetime.utcnow()

                audit = AuditLog(
                    actor="SYSTEM_SLA_WORKER",
                    action="USER_AUTO_SUSPENDED_SLA",
                    entity_type="USER",
                    entity_id=str(user.id),
                    detail={
                        "incident_id": inc.id,
                        "case_number": inc.case_number,
                        "risk_score": inc.risk_score,
                        "reason": "Critical threat incident unacknowledged after 30 minutes SLA",
                    },
                )
                db.add(audit)
                inc.summary = (inc.summary or "") + f" [AUTO-ACTION: User suspended at {datetime.utcnow()} due to 30-min SLA breach]"
                db.commit()
                logger.warning("AUTO-SUSPENDED user %s due to unacked Critical incident %s", user.id, inc.case_number)
    except Exception as e:
        logger.error("Error in check_and_apply_auto_suspensions: %s", e)
        db.rollback()
    finally:
        db.close()
