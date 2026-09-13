"""
Audit Service — The ONLY place in the codebase that writes to audit_log.
Every module MUST call write_audit() instead of inserting directly.
"""
from sqlalchemy.orm import Session
from app.models.audit import AuditLog
from typing import Optional, Any, Dict

def write_audit(
    db: Session,
    actor: str,
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    detail: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    """
    Insert an immutable audit record.

    Args:
        db:          SQLAlchemy session
        actor:       Who performed the action. Format: "user:<email>" or "system:<module>"
        action:      What happened. e.g. "flagged", "suspended", "acknowledged", "login"
        entity_type: What was acted on. e.g. "user", "incident", "risk_score", "alert"
        entity_id:   The ID of the entity (optional)
        detail:      Any extra JSON data (optional)

    Returns:
        The created AuditLog record

    Usage examples:
        write_audit(db, "system:isolation_forest", "flagged",       "user",      45, {"risk_score": 0.97})
        write_audit(db, "user:bilal@acme.com",     "acknowledged",  "alert",     201, {"note": "False positive"})
        write_audit(db, "system:pipeline",         "auto_suspended","user",      45, {"reason": "30 min unacked"})
    """
    log_entry = AuditLog(
        actor=actor,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        detail=detail or {},
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)
    return log_entry
