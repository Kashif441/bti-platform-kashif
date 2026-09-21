from sqlalchemy import Column, Integer, String, Float, ForeignKey, DateTime
from sqlalchemy.sql import func
from app.core.database import Base

class AssetRegistry(Base):
    __tablename__ = "asset_registry"

    id = Column(Integer, primary_key=True, index=True)
    resource_identifier = Column(String(500), unique=True, index=True, nullable=False)
    resource_type = Column(String(50), nullable=False) # 'file', 'db', 'repo', 'drive_folder'
    sensitivity_tier = Column(Integer, nullable=False) # 1 to 4
    d_score = Column(Float, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
