"""
app/services/heartbeat_monitor.py
Checks user heartbeats every 60s.
- Grace period (default 30 min): flag + alert to IT Head + Admin
- Force logout period (default 60 min): invalidate JWT session in Redis + set status = suspicious
"""
import logging
from datetime import datetime, timedelta

import redis as redis_lib

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.user import User, UserRole, AccountStatus
from app.services.audit_service import write_audit

logger = logging.getLogger(__name__)


def check_heartbeats():
    db = SessionLocal()
    r = redis_lib.from_url(settings.REDIS_URL)
    now = datetime.utcnow()

    grace_cutoff = now - timedelta(minutes=settings.HEARTBEAT_GRACE_MINUTES)
    force_cutoff = now - timedelta(minutes=settings.HEARTBEAT_FORCE_LOGOUT_MINUTES)

    try:
        # Only check active employees/analysts — roles that have the Electron agent
        monitored_roles = [UserRole.employee, UserRole.analyst, UserRole.team_lead]
        users = (
            db.query(User)
            .filter(
                User.account_status == AccountStatus.active,
                User.role.in_(monitored_roles),
                User.last_heartbeat.isnot(None),
            )
            .all()
        )

        for user in users:
            if not user.last_heartbeat:
                continue

            # Skip users who sent a graceful shutdown — normal PC power-off / end of day
            if r.exists(f"agent_offline:{user.id}"):
                continue

            alert_key = f"hb_alerted:{user.id}"
            logout_key = f"hb_logout:{user.id}"

            # ── Stage 2: Force logout ─────────────────────────────────────────
            if user.last_heartbeat < force_cutoff:
                if not r.exists(logout_key):
                    logger.warning("HEARTBEAT FORCE LOGOUT — user %s (%s)", user.id, user.email)
                    user.account_status = AccountStatus.suspicious
                    user.is_suspended = True
                    user.suspended_at = now

                    # Invalidate active JWT by blacklisting in Redis (30 min TTL)
                    r.setex(f"jwt_blacklist:{user.id}", 1800, "force_logout")
                    r.setex(logout_key, 3600, "done")
                    r.delete(alert_key)

                    write_audit(
                        db,
                        actor="SYSTEM_HEARTBEAT",
                        action="USER_FORCE_LOGOUT_HEARTBEAT",
                        entity_type="USER",
                        entity_id=user.id,
                        detail={
                            "last_heartbeat": user.last_heartbeat.isoformat(),
                            "minutes_silent": int((now - user.last_heartbeat).total_seconds() / 60),
                        },
                    )

            # ── Stage 1: Alert IT Head + Admin ───────────────────────────────
            elif user.last_heartbeat < grace_cutoff:
                if not r.exists(alert_key):
                    logger.warning("HEARTBEAT ALERT — user %s (%s) silent for >%d min",
                                   user.id, user.email, settings.HEARTBEAT_GRACE_MINUTES)

                    write_audit(
                        db,
                        actor="SYSTEM_HEARTBEAT",
                        action="HEARTBEAT_MISSED",
                        entity_type="USER",
                        entity_id=user.id,
                        detail={
                            "last_heartbeat": user.last_heartbeat.isoformat(),
                            "minutes_silent": int((now - user.last_heartbeat).total_seconds() / 60),
                        },
                    )

                    _send_heartbeat_alerts(db, user)
                    r.setex(alert_key, settings.HEARTBEAT_GRACE_MINUTES * 60, "alerted")
                    db.commit()

    except Exception as e:
        logger.error("Heartbeat monitor error: %s", e)
        db.rollback()
    finally:
        db.close()


def _send_heartbeat_alerts(db, user: User):
    from app.services.email_service import send_heartbeat_alert
    from app.models.user import UserRole, AccountStatus

    it_heads = db.query(User).filter(
        User.role == UserRole.it_head,
        User.account_status == AccountStatus.active,
    ).all()
    admins = db.query(User).filter(
        User.role == UserRole.admin,
        User.account_status == AccountStatus.active,
    ).all()

    it_head_email = it_heads[0].email if it_heads else ""
    admin_email = admins[0].email if admins else ""

    if it_head_email or admin_email:
        send_heartbeat_alert(it_head_email, admin_email, user.full_name, user.email)


def update_heartbeat(user_id: int):
    """Called from ingestion endpoint when agent sends a heartbeat event."""
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if user:
            user.last_heartbeat = datetime.utcnow()
            r = redis_lib.from_url(settings.REDIS_URL)
            # Clear grace/alert flags — agent is alive again
            r.delete(f"hb_alerted:{user_id}")
            r.delete(f"agent_offline:{user_id}")
            db.commit()
    except Exception as e:
        logger.error("update_heartbeat error: %s", e)
        db.rollback()
    finally:
        db.close()
