"""
app/models/feedback.py
SQLAlchemy model for analyst feedback loop on anomaly scores.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime
from app.core.database import Base


class AnalystFeedback(Base):
    __tablename__ = "analyst_feedback"

    id               = Column(Integer, primary_key=True, index=True)
    anomaly_score_id = Column(Integer, nullable=False, index=True)
    user_id          = Column(String, nullable=False, index=True)
    verdict          = Column(String, nullable=False)   # 'true_positive' | 'false_positive'
    analyst_id       = Column(String, nullable=False)   # Username/email of analyst
    notes            = Column(String, nullable=True)
    created_at       = Column(DateTime, default=datetime.utcnow, nullable=False)
