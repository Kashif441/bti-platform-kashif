"""
app/services/auto_suspension_worker.py
Auto-suspends users with unacknowledged HIGH/CRITICAL incidents.

Flow:
  1. On first detection: notify IT Head with a "Suspend Now" window (AUTO_SUSPEND_ALERT_MINUTES).
  2. If IT Head doesn't act within that window, auto-suspend the user.
"""
import logging
from datetime import datetime, timedelta, timezone

import redis as redis_lib

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.incident import IncidentCase
from app.models.user import User, UserRole, AccountStatus
from app.services.audit_service import write_audit

logger = logging.getLogger(__name__)


def check_and_apply_auto_suspensions():
    db = SessionLocal()
    r = redis_lib.from_url(settings.REDIS_URL)
    now = datetime.now(timezone.utc)

    # Alert window uses AUTO_SUSPEND_ALERT_MINUTES (default 10 min)
    alert_cutoff = now - timedelta(minutes=settings.AUTO_SUSPEND_ALERT_MINUTES)
    # Legacy SLA cutoff (30 min) retained as fallback
    sla_cutoff = now - timedelta(minutes=settings.AUTO_SUSPEND_MINUTES)

    try:
        unacked = (
            db.query(IncidentCase)
            .filter(
                IncidentCase.severity.in_(["HIGH", "CRITICAL"]),
                IncidentCase.status == "open",
                IncidentCase.created_at <= alert_cutoff,
            )
            .all()
        )

        for inc in unacked:
            user = _resolve_user(db, inc.user_id)
            if not user or user.account_status != AccountStatus.active:
                continue

            notify_key = f"sus_notified:{inc.id}"
            suspended_key = f"sus_done:{inc.id}"

            if r.exists(suspended_key):
                continue

            # ── Phase 2: auto-suspend after full window ───────────────────────
            if inc.created_at <= sla_cutoff:
                if not r.exists(suspended_key):
                    _auto_suspend(db, user, inc)
                    r.setex(suspended_key, 86400, "done")
                    r.delete(notify_key)
                    db.commit()

            # ── Phase 1: notify IT Head within alert window ───────────────────
            elif not r.exists(notify_key):
                _notify_it_head(db, user, inc, settings.AUTO_SUSPEND_ALERT_MINUTES)
                r.setex(notify_key, settings.AUTO_SUSPEND_ALERT_MINUTES * 60, "notified")
                db.commit()

    except Exception as e:
        logger.error("Auto-suspension error: %s", e)
        db.rollback()
    finally:
        db.close()


def _resolve_user(db, user_id_str) -> User:
    try:
        return db.query(User).filter(User.id == int(user_id_str)).first()
    except (ValueError, TypeError):
        return db.query(User).filter(User.email == user_id_str).first()


def _auto_suspend(db, user: User, inc: IncidentCase):
    user.is_suspended = True
    user.suspended_at = datetime.now(timezone.utc)
    user.account_status = AccountStatus.suspended

    write_audit(
        db,
        actor="SYSTEM_AUTO_SUSPEND",
        action="USER_AUTO_SUSPENDED_ALERT",
        entity_type="USER",
        entity_id=user.id,
        detail={
            "incident_id": inc.id,
            "case_number": getattr(inc, "case_number", None),
            "severity": inc.severity,
            "reason": f"{inc.severity} incident unacknowledged after {settings.AUTO_SUSPEND_MINUTES} min",
        },
        before={"account_status": "active"},
        after={"account_status": "suspended"},
    )
    inc.summary = (inc.summary or "") + \
        f" [AUTO-SUSPENDED at {datetime.utcnow()} after {settings.AUTO_SUSPEND_MINUTES}-min SLA breach]"
    logger.warning("AUTO-SUSPENDED user %s for incident %s", user.id, getattr(inc, "case_number", inc.id))


def _notify_it_head(db, user: User, inc: IncidentCase, window_minutes: int):
    from app.services.email_service import send_suspension_alert_to_it_head
    it_heads = db.query(User).filter(
        User.role == UserRole.it_head,
        User.account_status == AccountStatus.active,
    ).all()
    for it_head in it_heads:
        send_suspension_alert_to_it_head(
            it_head_email=it_head.email,
            user_name=user.full_name,
            user_email=user.email,
            reason=f"Severity: {inc.severity} - {getattr(inc, 'case_number', inc.id)}",
            minutes=window_minutes,
        )
    write_audit(
        db,
        actor="SYSTEM_AUTO_SUSPEND",
        action="SUSPENSION_ALERT_SENT",
        entity_type="USER",
        entity_id=user.id,
        detail={"incident_id": inc.id, "window_minutes": window_minutes},
    )
    logger.info("Suspension alert sent to IT Head for user %s (incident %s)", user.id, inc.id)
