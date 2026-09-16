"""
app/models/anomaly.py
Anomaly Scores — persistent record of every ML inference result.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, JSON
from app.core.database import Base


class AnomalyScore(Base):
    __tablename__ = "anomaly_scores"

    id              = Column(Integer, primary_key=True, index=True)
    user_id         = Column(String, nullable=False, index=True)

    # Raw model outputs
    if_score        = Column(Float, nullable=False)    # IsolationForest score [0,1]
    lstm_score      = Column(Float, nullable=False)    # LSTM reconstruction [0,1]

    # Fused Signal A
    signal_a        = Column(Float, nullable=False)    # max(if_score, lstm_score)

    # Feature snapshot for audit / explainability
    feature_snapshot = Column(JSON, nullable=True)     # the 15-feature vector dict

    scored_at       = Column(DateTime, default=datetime.utcnow, nullable=False)