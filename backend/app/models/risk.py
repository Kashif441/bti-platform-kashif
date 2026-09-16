"""
app/models/risk.py
Risk Scores — composite risk record written by /risk/compute endpoint.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, JSON
from app.core.database import Base


class RiskScore(Base):
    __tablename__ = "risk_scores"

    id              = Column(Integer, primary_key=True, index=True)
    user_id         = Column(String, nullable=False, index=True)

    # Four input signals
    signal_a        = Column(Float, nullable=False)
    signal_b        = Column(Float, nullable=False)
    signal_c        = Column(Float, nullable=False)
    signal_d        = Column(Float, nullable=False)

    # Fused output
    raw_score_r     = Column(Float, nullable=False)    # R = αA + βB + γC + δD
    risk_band       = Column(String, nullable=False)   # LOW / MEDIUM / HIGH / CRITICAL

    # Context snapshot
    context_snapshot = Column(JSON, nullable=True)     # the 5 binary indicators dict

    computed_at     = Column(DateTime, default=datetime.utcnow, nullable=False)