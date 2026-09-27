from sqlalchemy import Column, Integer, String, JSON, DateTime
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.sql import func
from app.core.database import Base


class AuditLog(Base):
    """
    Immutable, insert-only audit trail (M7).

    UPDATE / DELETE / TRUNCATE are blocked at the database level by migration 011
    (REVOKE + trigger). Only app.services.audit_service.write_audit() may insert.
    """
    __tablename__ = "audit_log"

    id          = Column(Integer, primary_key=True, index=True)
    actor       = Column(String, nullable=False)   # e.g. "system:isolation_forest" or "user:bilal@acme.com"
    action      = Column(String, nullable=False)   # e.g. "flagged", "alert_dispatched", "acknowledged"
    entity_type = Column(String, nullable=False, index=True)     # e.g. "user", "incident", "alert"
    entity_id   = Column(String(64), nullable=True, index=True)  # ids stored as text (int or string ids)
    # JSONB on PostgreSQL, plain JSON elsewhere (SQLite is used by the unit tests)
    detail      = Column(JSON().with_variant(JSONB(), "postgresql"), nullable=True)
    created_at  = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)
