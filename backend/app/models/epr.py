"""
app/models/epr.py
Event Processing Record — deduplication table for Phase 3 consumer idempotency.

One row per event_id. Status transitions: claimed → complete | failed.
A claimed row with an expired lease is eligible for replay (up to _EPR_MAX_ATTEMPTS).
"""
from sqlalchemy import Column, Integer, String, DateTime, Text
from app.core.database import Base


class EventProcessingRecord(Base):
    __tablename__ = "event_processing_records"

    id               = Column(Integer, primary_key=True, autoincrement=True)
    event_id         = Column(String, nullable=False, unique=True)
    status           = Column(String(20), nullable=False, default="claimed")
    worker_id        = Column(String(100), nullable=True)
    claim_token      = Column(String(36), nullable=True)
    claimed_at       = Column(DateTime(timezone=True), nullable=False)
    lease_expires_at = Column(DateTime(timezone=True), nullable=False)
    completed_at     = Column(DateTime(timezone=True), nullable=True)
    attempt_count    = Column(Integer, nullable=False, default=1)
    error            = Column(Text, nullable=True)
    # F1: recovery dispatch lease — set before publishing to RabbitMQ, committed before
    # any network I/O. Scheduler excludes rows where recovery_lease_expires_at > now.
    recovery_lease_expires_at = Column(DateTime(timezone=True), nullable=True)
