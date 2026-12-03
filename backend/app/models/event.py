"""
app/models/event.py
SQLAlchemy model for normalized security events.
"""
from datetime import datetime
from sqlalchemy import Column, Index, Integer, BigInteger, String, DateTime, text
from sqlalchemy.dialects.postgresql import JSONB
from app.core.database import Base


class NormalizedEvent(Base):
    __tablename__ = "normalized_events"

    id                = Column(Integer, primary_key=True, index=True)
    event_id          = Column(String, nullable=True, index=True)
    # source exists in DB (migration 004) but was missing from model; mapped here.
    source            = Column(String(50), nullable=False, server_default="SYSTEM")
    user_id           = Column(String, nullable=False, index=True)
    timestamp         = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    event_type        = Column(String, nullable=True)
    action_type       = Column(String, nullable=True)
    resource_accessed = Column(String, nullable=True)
    destination_ip    = Column(String, nullable=True)
    bytes_transferred = Column(BigInteger, default=0, nullable=False)
    detail            = Column(JSONB, nullable=True)

    __table_args__ = (
        # Partial unique index - enforces idempotency for events with a known event_id.
        # Created by migration 025. source/event_id columns already exist in the DB.
        Index(
            "ix_norm_events_identity",
            "source", "user_id", "event_id",
            unique=True,
            postgresql_where=text("event_id IS NOT NULL"),
        ),
    )
