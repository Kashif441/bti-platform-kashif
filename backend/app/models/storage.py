"""
app/models/storage.py
M9 Campus Secure Cloud Storage — SQLAlchemy models.
"""
from datetime import datetime
import enum
from sqlalchemy import Column, Integer, String, DateTime, BigInteger, Enum
from app.core.database import Base


class StorageAction(str, enum.Enum):
    backup         = "backup"
    access         = "access"
    failed_access  = "failed_access"
    delete         = "delete"


class StorageBackupEntry(Base):
    """
    Tracks every file backed up to MinIO S3 by the Electron agent.
    Insert-only (no UPDATE/DELETE) — provides immutable evidence chain.
    """
    __tablename__ = "storage_backup_entries"

    id            = Column(Integer, primary_key=True, index=True)
    user_id       = Column(String(64), nullable=False, index=True)      # employee who triggered the backup
    file_name     = Column(String(512), nullable=False)                  # original filename
    s3_key        = Column(String(1024), nullable=False)                 # MinIO object key
    department_id = Column(Integer, nullable=True)                       # FK to departments.id
    size_bytes    = Column(BigInteger, nullable=True)
    action        = Column(Enum(StorageAction), default=StorageAction.backup, nullable=False)
    content_type  = Column(String(128), nullable=True)
    created_at    = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
