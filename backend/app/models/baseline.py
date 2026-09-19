from sqlalchemy import Column, String, Float, DateTime, Integer, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.sql import func
from app.core.database import Base


class UserBaseline(Base):
    __tablename__ = "user_baselines"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False, index=True)
    department = Column(String(64), nullable=True)
    history_days = Column(Integer, default=0) # Tracks cold-start status (< 3 days)
    baseline_dimensions = Column(JSONB, nullable=False) # Stores mean, stddev per metric
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
