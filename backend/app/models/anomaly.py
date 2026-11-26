"""
app/models/anomaly.py
Anomaly Scores — persistent record of every ML inference result.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, JSON, Index
from sqlalchemy import text as sa_text
from app.core.database import Base


class AnomalyScore(Base):
    __tablename__ = "anomaly_scores"
    # F3: partial unique index on event_id — mirrors migration 028 exactly.
    __table_args__ = (
        Index(
            'ix_anomaly_scores_event_id',
            'event_id',
            unique=True,
            postgresql_where=sa_text('event_id IS NOT NULL'),
        ),
    )

    id              = Column(Integer, primary_key=True, index=True)
    user_id         = Column(String, nullable=False, index=True)
    event_id        = Column(String, nullable=True)  # partial uniqueness via __table_args__

    # Raw model outputs
    if_score        = Column(Float, nullable=False)    # IsolationForest score [0,1]
    lstm_score      = Column(Float, nullable=False)    # LSTM reconstruction [0,1]

    # Fused Signal A
    signal_a        = Column(Float, nullable=False)    # max(if_score, lstm_score)

    # Feature snapshot for audit / explainability
    feature_snapshot = Column(JSON, nullable=True)     # the 15-feature vector dict

    scored_at       = Column(DateTime, default=datetime.utcnow, nullable=False)