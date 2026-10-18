"""
Audit Service — single write point for the tamper-evident audit chain.
Every module MUST call write_audit() instead of inserting AuditLog directly.

Hash chaining:
  hash(n) = SHA-256( hash(n-1) + actor + action + entity_type + entity_id + timestamp + json(detail) )
  First record seeds with "GENESIS".
  Modifying, inserting or deleting any row breaks all subsequent hashes.
"""
import hashlib
import json
from datetime import datetime, timezone
from typing import Optional, Any, Dict
from sqlalchemy.orm import Session
from app.models.audit import AuditLog

# Actions performed by real users (not the ML pipeline or background workers)
_HUMAN_ACTIONS = {
    "USER_LOGIN",
    "USER_LOGOUT",
    "USER_INVITE_SENT",
    "USER_SUSPENDED",
    "USER_REINSTATED",
    "USER_AUTO_SUSPENDED_ALERT",
    "USER_FORCE_LOGOUT_HEARTBEAT",
    "ROLE_CHANGED",
    "PASSWORD_CHANGED",
    "PASSWORD_RESET_REQUESTED",
    "TOTP_ENABLED",
    "TOTP_RESET_VIA_SECURITY_QUESTIONS",
    "TOTP_RESET_FAILED_BAD_PASSWORD",
    "TOTP_RESET_FAILED_BAD_ANSWERS",
    "SECURITY_QUESTIONS_SET",
    "SECURITY_CHALLENGE_QUESTIONS_PASSED",
    "SECURITY_CHALLENGE_TOTP_PASSED",
    "SECURITY_CHALLENGE_TOTP_FAILED",
    "SECURITY_CHALLENGE_PASSED",
    "SECURITY_CHALLENGE_FAILED",
    "INCIDENT_CREATED",
    "INCIDENT_UPDATED",
    "INCIDENT_STATUS_CHANGED",
    "INCIDENT_NOTE_ADDED",
    "INCIDENT_CLOSED",
    "ALERT_ACKNOWLEDGED",
    "ALERT_DISMISSED",
    "FILE_BACKUP_STORED",
    "VAULT_OPENED",
    "VAULT_FILES_LISTED",
    "VAULT_FILE_DOWNLOADED",
    "RECOVERY_REQUEST_SUBMITTED",
    "RECOVERY_REQUEST_APPROVED",
    "RECOVERY_REQUEST_REJECTED",
    "FEEDBACK_SUBMITTED",
}


def _compute_hash(prev_hash: str, actor: str, action: str,
                  entity_type: str, entity_id: Optional[int],
                  timestamp: str, detail: dict) -> str:
    raw = "|".join([
        prev_hash or "GENESIS",
        actor or "",
        action or "",
        entity_type or "",
        str(entity_id or ""),
        timestamp,
        json.dumps(detail or {}, sort_keys=True, default=str),
    ])
    return hashlib.sha256(raw.encode()).hexdigest()


def write_audit(
    db: Session,
    actor: str,
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    detail: Optional[Dict[str, Any]] = None,
    before: Optional[Dict[str, Any]] = None,
    after: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    """
    Insert a tamper-evident audit record into the chain.

    Args:
        db:          SQLAlchemy session
        actor:       Who acted — "user:<email>" or "system:<module>" or raw email/id
        action:      What happened — e.g. "USER_SUSPENDED", "INCIDENT_CREATED"
        entity_type: What was acted on — e.g. "USER", "INCIDENT", "STORAGE"
        entity_id:   PK of the affected entity (optional)
        detail:      Extra context as a JSON dict (optional)
        before:      State before the action, e.g. {"status": "active"} (optional)
        after:       State after the action,  e.g. {"status": "suspended"} (optional)

    Returns:
        The created AuditLog record
    """
    detail = detail or {}
    now_iso = datetime.now(timezone.utc).isoformat()
    category = "human" if action in _HUMAN_ACTIONS else "system"

    # Get previous record's hash for chaining
    last = db.query(AuditLog.hash).order_by(AuditLog.id.desc()).first()
    prev_hash = last[0] if last and last[0] else "GENESIS"

    record_hash = _compute_hash(prev_hash, actor, action, entity_type, entity_id, now_iso, detail)

    entry = AuditLog(
        actor=actor,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        detail=detail,
        hash=record_hash,
        hash_ts=now_iso,
        before_value=before,
        after_value=after,
        category=category,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry
