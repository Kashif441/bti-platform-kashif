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
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.models.audit import AuditLog

_CHAIN_LOCK_KEY = 7_420_001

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
    category = "human" if action in _HUMAN_ACTIONS else "system"

    # Serialise chain writers so two records can never claim the same predecessor.
    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _CHAIN_LOCK_KEY})
    now_iso = datetime.now(timezone.utc).isoformat()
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


def write_audit_no_commit(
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
    Insert a tamper-evident audit record into the chain WITHOUT committing.

    The caller owns the transaction and must call db.commit() after.
    Acquires pg_advisory_xact_lock(_CHAIN_LOCK_KEY) — caller MUST already hold
    the EPR row lock (SELECT FOR UPDATE) before calling this to maintain the
    global lock order: EPR row lock → advisory lock.
    """
    detail = detail or {}
    category = "human" if action in _HUMAN_ACTIONS else "system"

    db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _CHAIN_LOCK_KEY})
    now_iso = datetime.now(timezone.utc).isoformat()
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
    return entry


def verify_audit_chain(db: Session) -> Dict[str, Any]:
    """Re-walk the whole table with the writer's rule: each record chains from the hash of the
    record immediately before it (GENESIS when that record has no hash).
    Records without a hash were written outside the chain; they are counted, not treated as breaks."""
    prev_hash = None
    checked = unhashed = 0
    for row in db.query(AuditLog).order_by(AuditLog.id.asc()).yield_per(500):
        if not row.hash:
            unhashed += 1
            prev_hash = None
            continue
        ts = row.hash_ts or (row.created_at.isoformat() if row.created_at else "")
        expected = _compute_hash(prev_hash or "GENESIS", row.actor, row.action, row.entity_type,
                                 row.entity_id, ts, row.detail or {})
        checked += 1
        if row.hash != expected:
            return {"valid": False, "checked": checked, "unhashed": unhashed, "first_broken_id": row.id,
                    "message": f"Record #{row.id} does not match its stored hash. It or an earlier record was altered."}
        prev_hash = row.hash
    return {"valid": True, "checked": checked, "unhashed": unhashed, "first_broken_id": None,
            "message": f"All {checked} hashed records verified."
                       + (f" {unhashed} older records were written without a hash." if unhashed else "")}
