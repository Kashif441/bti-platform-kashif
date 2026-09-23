"""
app/models/asset.py
M1.1 Critical Crown Jewel Asset Registry — persisted to PostgreSQL.
"""
from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Float, DateTime
from app.core.database import Base


class AssetRegistry(Base):
    __tablename__ = "asset_registry"

    id         = Column(Integer, primary_key=True, index=True)
    name       = Column(String, nullable=False)
    asset_type = Column(String, nullable=False)
    tier       = Column(Integer, nullable=False, default=3)   # 1=Crown Jewel … 4=Low
    d_score    = Column(Float,   nullable=False, default=0.25) # Signal D weight
    owner      = Column(String, nullable=True)
    location   = Column(String, nullable=True)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
