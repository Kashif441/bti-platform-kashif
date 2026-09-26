"""
app/models/storage.py
M9 Campus Secure Cloud Storage — SQLAlchemy models.
"""
from datetime import datetime
import enum
from sqlalchemy import Column, Integer, String, DateTime, BigInteger, Enum, Text
from app.core.database import Base


class StorageAction(str, enum.Enum):
    backup         = "backup"
    access         = "access"
    failed_access  = "failed_access"
    delete         = "delete"


class RecoveryStatus(str, enum.Enum):
    pending  = "pending"
    approved = "approved"
    rejected = "rejected"


class StorageBackupEntry(Base):
    """
    Tracks every file backed up to MinIO S3 by the Electron agent.
    Insert-only (no UPDATE/DELETE) — provides immutable evidence chain.
    """
    __tablename__ = "storage_backup_entries"

    id            = Column(Integer, primary_key=True, index=True)
    user_id       = Column(String(64), nullable=False, index=True)
    file_name     = Column(String(512), nullable=False)
    s3_key        = Column(String(1024), nullable=False)
    department_id = Column(Integer, nullable=True)
    size_bytes    = Column(BigInteger, nullable=True)
    action        = Column(Enum(StorageAction), default=StorageAction.backup, nullable=False)
    content_type  = Column(String(128), nullable=True)
    created_at    = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)


class RecoveryRequest(Base):
    """
    Employee submits a recovery request for a backed-up file.
    Manager/Admin approves or rejects. Admin can approve own requests.
    """
    __tablename__ = "recovery_requests"

    id           = Column(Integer, primary_key=True, index=True)
    user_id      = Column(String(64), nullable=False, index=True)   # who is requesting
    file_name    = Column(String(512), nullable=False)               # display name
    s3_key       = Column(String(1024), nullable=False)              # MinIO key to restore
    reason       = Column(Text, nullable=True)                       # why they need it back
    status       = Column(Enum(RecoveryStatus), default=RecoveryStatus.pending, nullable=False, index=True)
    reviewed_by  = Column(String(64), nullable=True)                 # manager/admin who acted
    review_note  = Column(Text, nullable=True)                       # optional note
    created_at   = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)
    reviewed_at  = Column(DateTime, nullable=True)
