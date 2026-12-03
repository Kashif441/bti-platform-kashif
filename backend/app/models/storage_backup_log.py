"""
app/models/storage_backup_log.py
Insert-only storage event log - M8 Storage & Backup Monitoring.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, BigInteger, Text
from app.core.database import Base


class StorageBackupLog(Base):
    __tablename__ = "storage_backup_log"

    id             = Column(Integer, primary_key=True, index=True)
    event_type     = Column(String(64), nullable=False, index=True)   # backup_created, backup_failed, file_deleted, etc.
    bucket         = Column(String(128), nullable=True)               # MinIO bucket name
    object_key     = Column(String(512), nullable=True)               # object path
    size_bytes     = Column(BigInteger, nullable=True)
    actor          = Column(String(64), nullable=True, index=True)    # user/system that triggered event
    status         = Column(String(32), nullable=False, default="success")
    detail         = Column(Text, nullable=True)
    created_at     = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
