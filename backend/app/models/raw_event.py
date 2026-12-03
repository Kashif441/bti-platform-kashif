"""
app/models/raw_event.py
Raw Events table - stores unprocessed events before normalization.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, Text, JSON
from app.core.database import Base


class RawEvent(Base):
    __tablename__ = "raw_events"

    id             = Column(Integer, primary_key=True, index=True)
    source         = Column(String(64), nullable=False, index=True)   # vpn, gitlab, gdrive, etc.
    user_id        = Column(String(64), nullable=True, index=True)
    raw_payload    = Column(JSON, nullable=False)                      # original connector payload
    received_at    = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    processed      = Column(String(16), default="pending", nullable=False)  # pending / done / failed
    normalized_id  = Column(Integer, nullable=True)                   # FK to normalized_events.id after processing
