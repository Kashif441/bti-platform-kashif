from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, BigInteger
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.sql import func
from app.core.database import Base

class RawEvent(Base):
    __tablename__ = "raw_events"

    id = Column(BigInteger, primary_key=True, index=True)
    source = Column(String(50), nullable=False)
    payload = Column(JSONB, nullable=False)
    received_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

class NormalizedEvent(Base):
    __tablename__ = "normalized_events"

    id = Column(BigInteger, primary_key=True, autoincrement=True) # Usually part of primary key with event_time in Timescale
    raw_event_id = Column(BigInteger, ForeignKey("raw_events.id", ondelete="CASCADE"))
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"))
    event_type = Column(String(50), nullable=False)
    resource_identifier = Column(String(500))
    asset_tier = Column(Integer, default=3)
    event_time = Column(DateTime(timezone=True), primary_key=True, nullable=False)
    metadata_ = Column("metadata", JSONB, default={})
