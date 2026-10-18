from sqlalchemy import Column, Integer, String, JSON, DateTime, Text
from sqlalchemy.sql import func
from app.core.database import Base

class AuditLog(Base):
    __tablename__ = "audit_log"

    id           = Column(Integer, primary_key=True, index=True)
    actor        = Column(String,  nullable=False)
    action       = Column(String,  nullable=False)
    entity_type  = Column(String,  nullable=False)
    entity_id    = Column(Integer, nullable=True)
    detail       = Column(JSON,    nullable=True)
    # Tamper-evident chain
    hash         = Column(Text,    nullable=True)   # SHA-256 of (prev_hash + record fields)
    hash_ts      = Column(Text,    nullable=True)   # ISO timestamp used when computing hash
    # State change capture
    before_value = Column(JSON,    nullable=True)   # state before this action
    after_value  = Column(JSON,    nullable=True)   # state after this action
    # Human vs system categorisation
    category     = Column(String,  nullable=True, default="system")  # 'human' | 'system'
    created_at   = Column(DateTime(timezone=True), server_default=func.now())
