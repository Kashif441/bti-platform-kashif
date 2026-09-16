from sqlalchemy import Column, Integer, String, JSON, DateTime
from sqlalchemy.sql import func
from app.core.database import Base

class AuditLog(Base):
    __tablename__ = "audit_log"

    id          = Column(Integer, primary_key=True, index=True)
    actor       = Column(String, nullable=False)   # e.g. "system:isolation_forest" or "user:bilal"
    action      = Column(String, nullable=False)   # e.g. "flagged", "suspended", "acknowledged"
    entity_type = Column(String, nullable=False)   # e.g. "user", "incident", "risk_score"
    entity_id   = Column(Integer, nullable=True)
    detail      = Column(JSON, nullable=True)
    created_at  = Column(DateTime(timezone=True), server_default=func.now())
