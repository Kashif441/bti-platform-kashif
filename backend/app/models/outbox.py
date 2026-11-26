"""
app/models/outbox.py
Transactional outbox for raw_events RabbitMQ publishing (IDEM-01 Phase 2).

A row is inserted in the SAME DB transaction as its NormalizedEvent.
publish_event() is attempted immediately after commit; on failure the row
stays 'pending' and the scheduler retries it up to MAX_PUBLISH_ATTEMPTS times.

States:
  pending   – not yet successfully published
  published – publish_event() returned True at least once
  failed    – max retries exhausted; operator action required
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, Text, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from app.core.database import Base


class RawEventsOutbox(Base):
    __tablename__ = "raw_events_outbox"

    id                  = Column(Integer, primary_key=True, autoincrement=True)
    # NULL for the storage.py path which has no NormalizedEvent row.
    normalized_event_id = Column(
        Integer,
        ForeignKey("normalized_events.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    source              = Column(String(50), nullable=False)
    user_id             = Column(String, nullable=False)
    event_id            = Column(String, nullable=True)
    payload             = Column(JSONB, nullable=False)
    queue_name          = Column(String(100), nullable=False, server_default="raw_events")
    state               = Column(String(20), nullable=False, default="pending")
    attempt_count       = Column(Integer, nullable=False, default=0)
    last_attempt_at     = Column(DateTime, nullable=True)
    created_at          = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    error               = Column(Text, nullable=True)
