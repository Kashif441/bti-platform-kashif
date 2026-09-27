"""
Audit Service (M7) - the ONLY place in the codebase that writes to audit_log.
Every module MUST call write_audit() instead of inserting directly.

The table is insert-only: UPDATE/DELETE/TRUNCATE are rejected by the database
itself (see alembic/versions/011_audit_log_hardening.py). This module therefore
exposes write and read helpers only - there is deliberately no update/delete.
"""
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models.audit import AuditLog


def write_audit(
    db: Session,
    actor: str,
    action: str,
    entity_type: str,
    entity_id: Any = None,
    detail: Optional[Dict[str, Any]] = None,
    created_at: Optional[datetime] = None,
) -> AuditLog:
    """
    Insert an immutable audit record, commit it and return it.

    Args:
        db:          SQLAlchemy session
        actor:       Who acted. Format: "user:<email>" or "system:<module>"
        action:      What happened, e.g. "flagged", "alert_dispatched", "acknowledged"
        entity_type: What was acted on, e.g. "user", "incident", "risk_score", "alert"
        entity_id:   Id of the entity (int or str, stored as text). Optional.
        detail:      Extra JSON data. Optional.
        created_at:  Override the timestamp (only used by the seed script to back-date rows).

    Examples:
        write_audit(db, "system:isolation_forest", "flagged",      "user",  45,  {"risk_score": 0.97})
        write_audit(db, "user:bilal@acme.com",     "acknowledged", "alert", 201, {"note": "False positive"})
    """
    entry = AuditLog(
        actor=actor,
        action=action,
        entity_type=entity_type,
        entity_id=None if entity_id is None else str(entity_id),
        detail=detail or {},
    )
    if created_at is not None:
        entry.created_at = created_at
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


def _apply_filters(
    query,
    entity_type: Optional[str],
    entity_id: Optional[Any],
    date_from: Optional[datetime],
    date_to: Optional[datetime],
    actor: Optional[str] = None,
    action: Optional[str] = None,
):
    if entity_type:
        query = query.filter(AuditLog.entity_type == entity_type)
    if entity_id is not None and str(entity_id) != "":
        query = query.filter(AuditLog.entity_id == str(entity_id))
    if actor:
        query = query.filter(AuditLog.actor == actor)
    if action:
        query = query.filter(AuditLog.action == action)
    if date_from is not None:
        query = query.filter(AuditLog.created_at >= date_from)
    if date_to is not None:
        query = query.filter(AuditLog.created_at < date_to)
    return query


def query_audit(
    db: Session,
    entity_type: Optional[str] = None,
    entity_id: Optional[Any] = None,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    actor: Optional[str] = None,
    action: Optional[str] = None,
    page: int = 1,
    page_size: int = 25,
) -> Tuple[List[AuditLog], int]:
    """Paginated read (newest first). `date_to` is exclusive. Returns (rows, total)."""
    q = _apply_filters(db.query(AuditLog), entity_type, entity_id, date_from, date_to, actor, action)
    total = q.count()
    rows = (
        q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return rows, total


def export_audit(
    db: Session,
    entity_type: Optional[str] = None,
    entity_id: Optional[Any] = None,
    date_from: Optional[datetime] = None,
    date_to: Optional[datetime] = None,
    limit: int = 10000,
) -> List[AuditLog]:
    """Unpaginated read used by CSV/PDF export (oldest first, capped at `limit`)."""
    q = _apply_filters(db.query(AuditLog), entity_type, entity_id, date_from, date_to)
    return q.order_by(AuditLog.created_at.asc(), AuditLog.id.asc()).limit(limit).all()


def get_audit_record(db: Session, record_id: int) -> Optional[AuditLog]:
    return db.get(AuditLog, record_id)
