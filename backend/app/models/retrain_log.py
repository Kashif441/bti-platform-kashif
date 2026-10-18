"""
app/models/retrain_log.py
Stores history of every model retraining run.
"""
from sqlalchemy import Column, Integer, String, Float, Boolean, Text, DateTime
from sqlalchemy.sql import func
from app.core.database import Base


class RetrainLog(Base):
    __tablename__ = "retrain_log"

    id                  = Column(Integer, primary_key=True, index=True)
    triggered_by        = Column(String(100), nullable=False)           # "admin@bti.local" or "scheduler"
    status              = Column(String(20),  nullable=False)           # running | completed | failed | rejected
    xgb_auroc_before    = Column(Float, nullable=True)
    xgb_auroc_after     = Column(Float, nullable=True)
    lstm_auroc_before   = Column(Float, nullable=True)
    lstm_auroc_after    = Column(Float, nullable=True)
    cert_rows           = Column(Integer, nullable=True)                # CERT CSV rows used
    real_rows           = Column(Integer, nullable=True)                # DB event rows used
    total_rows          = Column(Integer, nullable=True)
    promoted            = Column(Boolean, default=False)                # True = new model deployed
    rejection_reason    = Column(Text, nullable=True)                   # why rejected or failed
    duration_seconds    = Column(Float, nullable=True)
    created_at          = Column(DateTime(timezone=True), server_default=func.now())
    completed_at        = Column(DateTime(timezone=True), nullable=True)
