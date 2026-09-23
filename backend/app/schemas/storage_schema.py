"""
app/schemas/storage_schema.py
Pydantic schemas for M9 Storage endpoints.
"""
from datetime import datetime
from typing import Optional, List
from pydantic import BaseModel


class BackupUploadResponse(BaseModel):
    status: str
    bucket: str
    s3_key: str
    filename: str
    uploaded_at: str


class StorageFileItem(BaseModel):
    key: str
    size_bytes: int
    last_modified: str
    etag: Optional[str] = None


class BrowseResponse(BaseModel):
    bucket: str
    total_files: int
    files: List[StorageFileItem]
    authorized_role: str


class DownloadResponse(BaseModel):
    status: str
    bucket: str
    s3_key: str
    download_url: str
    expires_in_seconds: int
    authorized_role: str


class StorageAuditEntry(BaseModel):
    id: int
    user_id: Optional[str] = None
    file_name: Optional[str] = None
    s3_key: Optional[str] = None
    action: Optional[str] = None
    size_bytes: Optional[int] = None
    created_at: Optional[str] = None
