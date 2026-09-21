from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, Text, JSON
from app.core.database import Base

class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, index=True)
    event_id = Column(Integer, nullable=True)
    severity = Column(String)
    risk_score = Column(Float)
    title = Column(String)
    description = Column(Text, nullable=True)
    status = Column(String, default="pending")
    channels_sent = Column(JSON, default=list)
    sent_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
