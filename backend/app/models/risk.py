"""
app/models/risk.py
Risk Scores - composite risk record written by /risk/compute endpoint.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, JSON, Index
from sqlalchemy import text as sa_text
from app.core.database import Base


class RiskScore(Base):
    __tablename__ = "risk_scores"
    # F3: partial unique index on event_id - mirrors migration 028 exactly.
    # Using __table_args__ avoids the metadata discrepancy that Column(unique=True)
    # creates (which describes a full unique index, not the partial one in the migration).
    __table_args__ = (
        Index(
            'ix_risk_scores_event_id',
            'event_id',
            unique=True,
            postgresql_where=sa_text('event_id IS NOT NULL'),
        ),
    )

    id              = Column(Integer, primary_key=True, index=True)
    user_id         = Column(String, nullable=False, index=True)
    event_id        = Column(String, nullable=True)  # partial uniqueness via __table_args__

    # Four input signals
    signal_a        = Column(Float, nullable=False)
    signal_b        = Column(Float, nullable=False)
    signal_c        = Column(Float, nullable=False)
    signal_d        = Column(Float, nullable=False)

    # Fused output
    raw_score_r     = Column(Float, nullable=False)    # R = αA + βB + γC + δD
    probability_p   = Column(Float, nullable=True)     # sigmoid(R) calibrated probability
    risk_band       = Column(String, nullable=False)   # LOW / MEDIUM / HIGH / CRITICAL

    # Weight snapshot at time of computation
    alpha           = Column(Float, nullable=True)
    beta            = Column(Float, nullable=True)
    gamma           = Column(Float, nullable=True)
    delta           = Column(Float, nullable=True)

    # Context snapshot
    context_snapshot = Column(JSON, nullable=True)     # the 5 binary indicators dict

    computed_at     = Column(DateTime, default=datetime.utcnow, nullable=False)