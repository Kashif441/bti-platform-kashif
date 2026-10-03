"""
app/models/event.py
SQLAlchemy model for normalized security events.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, BigInteger, String, DateTime
from sqlalchemy.dialects.postgresql import JSONB
from app.core.database import Base


class NormalizedEvent(Base):
    __tablename__ = "normalized_events"

    id                = Column(Integer, primary_key=True, index=True)
    event_id          = Column(String, nullable=True, index=True)
    user_id           = Column(String, nullable=False, index=True)
    timestamp         = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    event_type        = Column(String, nullable=True)
    action_type       = Column(String, nullable=True)
    resource_accessed = Column(String, nullable=True)
    destination_ip    = Column(String, nullable=True)
    bytes_transferred = Column(BigInteger, default=0, nullable=False)
    detail            = Column(JSONB, nullable=True)
