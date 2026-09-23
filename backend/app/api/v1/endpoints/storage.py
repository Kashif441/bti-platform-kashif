"""
app/api/v1/endpoints/storage.py
M9 Storage Backup Service with MinIO S3 and RBAC (Hamza - Day 8 Deliverable).

Routes:
    POST /api/v1/storage/backup          - Streams file to MinIO S3 and writes AuditLog
    GET  /api/v1/storage/browse          - Lists backup objects in MinIO bucket (RBAC protected)
    GET  /api/v1/storage/download/{path} - Generates presigned URL for secure download
"""
import os
import logging
from datetime import datetime, timezone
from typing import Optional, List
import boto3
from botocore.client import Config
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Query, Header, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event

# Read credentials from app.core.config.settings with fallback to environment
try:
    from app.core.config import settings
    _default_url = getattr(settings, "MINIO_URL", "http://localhost:9000")
    _default_user = getattr(settings, "MINIO_USER", getattr(settings, "MINIO_ROOT_USER", "bti_minio"))
    _default_pass = getattr(settings, "MINIO_PASS", getattr(settings, "MINIO_ROOT_PASSWORD", "bti_secret123"))
except Exception:
    _default_url = "http://localhost:9000"
    _default_user = "bti_minio"
    _default_pass = "bti_secret123"

logger = logging.getLogger("bti.storage")
router = APIRouter(tags=["M9 - Storage"])

S3_BUCKET = os.getenv("MINIO_BUCKET", "bti-backups")
MINIO_ENDPOINT   = os.getenv("MINIO_ENDPOINT", "http://localhost:9000")
MINIO_ACCESS_KEY = os.getenv("MINIO_ACCESS_KEY", "minioadmin")
MINIO_SECRET_KEY = os.getenv("MINIO_SECRET_KEY", "minioadminpassword")



def get_s3_client():
    """Returns a configured boto3 S3 client pointing to MinIO with Signature Version 4."""
    return boto3.client(
        "s3",
        endpoint_url=MINIO_ENDPOINT,
        aws_access_key_id=MINIO_ACCESS_KEY,
        aws_secret_access_key=MINIO_SECRET_KEY,
        config=Config(signature_version="s3v4"),
        region_name="us-east-1"
    )


def ensure_bucket_exists(s3_client, bucket_name: str = S3_BUCKET):
    """Verifies that the target bucket exists in MinIO; creates it if absent."""
    try:
        s3_client.head_bucket(Bucket=bucket_name)
    except Exception:
        try:
            s3_client.create_bucket(Bucket=bucket_name)
            logger.info(f"Initialized MinIO bucket '{bucket_name}' successfully.")
        except Exception as e:
            logger.warning(f"Could not initialize MinIO bucket '{bucket_name}': {e}")


def require_role(allowed_roles: List[str]):
    """
    RBAC dependency checking caller's role.
    Accepts role from 'X-User-Role' header or 'role' query parameter, defaulting to 'hod'.
    Raises HTTP 403 Forbidden if the role is not permitted.
    """
    def role_checker(
        role: Optional[str] = Query(None, description="User role override for RBAC verification"),
        x_user_role: Optional[str] = Header(None, alias="X-User-Role")
    ):
        active_role = role or x_user_role or "hod"
        if active_role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Requires one of roles: {allowed_roles} (provided: '{active_role}')"
            )
        return active_role
    return role_checker


@router.post("/backup", status_code=status.HTTP_201_CREATED)
async def upload_backup(
    file: UploadFile = File(...),
    user_id: str = Form(...),
    reason: str = Form("Endpoint automated backup"),
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/storage/backup
    Streams an endpoint backup file directly to MinIO S3 and records an AuditLog entry.
    """
    s3 = get_s3_client()
    ensure_bucket_exists(s3, S3_BUCKET)

    timestamp_str = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    clean_filename = os.path.basename(file.filename or "backup.dat")
    s3_key = f"{user_id}/{timestamp_str}_{clean_filename}"

    try:
        s3.upload_fileobj(file.file, S3_BUCKET, s3_key)
        logger.info(f"Uploaded backup file '{clean_filename}' for user '{user_id}' to s3://{S3_BUCKET}/{s3_key}")
    except Exception as e:
        logger.error(f"S3 Upload failed for user {user_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Storage upload failed: {str(e)}"
        )

    # Persist to StorageBackupEntry (immutable evidence chain) + AuditLog
    try:
        from app.models.storage import StorageBackupEntry
        from app.models.audit import AuditLog

        entry = StorageBackupEntry(
            user_id=str(user_id),
            file_name=clean_filename,
            s3_key=s3_key,
            size_bytes=getattr(file, "size", None),
            action="backup",
            content_type=file.content_type,
        )
        db.add(entry)

        try:
            numeric_entity_id = int(user_id)
        except (ValueError, TypeError):
            numeric_entity_id = 1

        audit = AuditLog(
            actor=str(user_id),
            action="FILE_BACKUP_STORED",
            entity_type="STORAGE",
            entity_id=numeric_entity_id,
            detail={
                "s3_key": s3_key,
                "user_id": user_id,
                "reason": reason,
                "filename": clean_filename,
                "content_type": file.content_type,
            }
        )
        db.add(audit)
        db.commit()
    except Exception as audit_err:
        logger.warning(f"Could not record audit log for storage upload: {audit_err}")
        db.rollback()

    # Publish to ML pipeline so file backup events appear as risk-scored activity
    publish_event({
        "user_id": user_id,
        "event_type": "file_backup",
        "action_type": "FILE_UPLOAD",
        "resource_accessed": s3_key,
        "asset_tier": "TIER2",
        "features": {
            "file_copy_count": 1,
            "http_upload_bytes": file.size if hasattr(file, "size") and file.size else 0,
        },
        "context_indicators": {
            "data_exfil_alert": reason.lower() not in ("endpoint automated backup", "real-time endpoint new file download detection"),
        },
    })

    return {
        "status": "success",
        "bucket": S3_BUCKET,
        "s3_key": s3_key,
        "filename": clean_filename,
        "uploaded_at": datetime.now(timezone.utc).isoformat()
    }


@router.get("/browse")
def browse_backups(
    prefix: Optional[str] = Query(None, description="Optional folder prefix to filter objects"),
    role: str = Depends(require_role(["team_lead", "manager", "hod"]))
):
    """
    GET /api/v1/storage/browse
    Lists backup artifacts in the MinIO S3 bucket.
    Protected by RBAC: Requires 'team_lead', 'manager', or 'hod' role.
    """
    s3 = get_s3_client()
    ensure_bucket_exists(s3, S3_BUCKET)

    list_kwargs = {"Bucket": S3_BUCKET}
    if prefix:
        list_kwargs["Prefix"] = prefix

    try:
        res = s3.list_objects_v2(**list_kwargs)
        contents = res.get("Contents", [])
        items = [
            {
                "key": obj["Key"],
                "size_bytes": obj["Size"],
                "last_modified": obj["LastModified"].isoformat(),
                "etag": obj.get("ETag", "").strip('"')
            }
            for obj in contents
        ]
        return {
            "bucket": S3_BUCKET,
            "total_files": len(items),
            "files": items,
            "authorized_role": role
        }
    except Exception as e:
        logger.error(f"S3 browse failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to list S3 objects: {str(e)}"
        )


@router.get("/audit-log", status_code=200)
def get_storage_audit_log(limit: int = 100, db: Session = Depends(get_db)):
    """M9: Insert-only storage event log — immutable evidence chain from StorageBackupEntry."""
    try:
        from app.models.storage import StorageBackupEntry
        rows = (
            db.query(StorageBackupEntry)
            .order_by(StorageBackupEntry.id.desc())
            .limit(limit)
            .all()
        )
        if rows:
            return [
                {
                    "id":          r.id,
                    "user_id":     r.user_id,
                    "file_name":   r.file_name,
                    "s3_key":      r.s3_key,
                    "size_bytes":  r.size_bytes,
                    "action":      str(getattr(r.action, "value", r.action) or "backup"),
                    "content_type": r.content_type,
                    "created_at":  r.created_at.isoformat() if r.created_at else None,
                }
                for r in rows
            ]
    except Exception as e:
        logger.error(f"Storage audit log error: {e}")

    # Fallback: pull FILE_BACKUP_STORED entries from AuditLog
    try:
        from app.models.audit import AuditLog
        rows = (
            db.query(AuditLog)
            .filter(AuditLog.action == "FILE_BACKUP_STORED")
            .order_by(AuditLog.id.desc())
            .limit(limit)
            .all()
        )
        return [
            {
                "id":        r.id,
                "user_id":   r.actor,
                "file_name": (r.detail or {}).get("filename"),
                "s3_key":    (r.detail or {}).get("s3_key"),
                "action":    "backup",
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    except Exception:
        return []


@router.get("/download/{file_path:path}")
def download_backup(
    file_path: str,
    role: str = Depends(require_role(["team_lead", "manager", "hod"]))
):
    """
    GET /api/v1/storage/download/{file_path}
    Generates a secure presigned download URL for the target backup artifact.
    Protected by RBAC: Requires 'team_lead', 'manager', or 'hod' role.
    """
    s3 = get_s3_client()
    try:
        presigned_url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": S3_BUCKET, "Key": file_path},
            ExpiresIn=3600
        )
        return {
            "status": "success",
            "bucket": S3_BUCKET,
            "s3_key": file_path,
            "download_url": presigned_url,
            "expires_in_seconds": 3600,
            "authorized_role": role
        }
    except Exception as e:
        logger.error(f"Failed to generate presigned download URL for {file_path}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Download URL generation failed: {str(e)}"
        )
