"""
app/models/explain.py
SQLAlchemy model for persistent SHAP event explanations and MITRE TTPs.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, JSON
from app.core.database import Base


class EventExplanation(Base):
    __tablename__ = "event_explanations"

    id                     = Column(Integer, primary_key=True, index=True)
    risk_score_id          = Column(Integer, nullable=False, unique=True, index=True)
    user_id                = Column(String, nullable=False, index=True)
    plain_language_summary = Column(String, nullable=False)
    top_reasons            = Column(JSON, nullable=False)  # List of top-5 SHAP feature dicts
    mitre_ttps             = Column(JSON, nullable=False)  # List of mapped MITRE TTP dicts
    created_at             = Column(DateTime, default=datetime.utcnow, nullable=False)
