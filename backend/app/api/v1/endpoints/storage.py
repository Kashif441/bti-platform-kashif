"""
app/api/v1/endpoints/storage.py
M9 Storage Backup Service with MinIO S3 and RBAC.
"""
import boto3
import logging
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.audit import AuditLog

logger = logging.getLogger(__name__)
router = APIRouter(tags=["M9 - Storage"])

S3_BUCKET = "bti-backups"


def get_s3_client():
    return boto3.client(
        "s3",
        endpoint_url="http://localhost:9000",
        aws_access_key_id="minioadmin",
        aws_secret_access_key="minioadmin"
    )


def require_role(allowed_roles: list):
    """RBAC dependency placeholder for storage operations."""
    def role_checker(role: str = "hod"):  # Retrieved from current_user in production
        if role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Requires one of: {allowed_roles}"
            )
        return role
    return role_checker


@router.post("/backup")
async def upload_backup(
    file: UploadFile = File(...),
    user_id: str = Form(...),
    reason: str = Form("Endpoint automated backup"),
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/storage/backup
    Streams file directly to MinIO S3 and creates an audit entry.
    """
    s3 = get_s3_client()
    key = f"{user_id}/{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}_{file.filename}"

    try:
        s3.upload_fileobj(file.file, S3_BUCKET, key)
    except Exception as e:
        logger.error(f"S3 Upload failed: {e}")
        raise HTTPException(500, f"Storage upload failed: {str(e)}")

    # Audit log
    audit = AuditLog(
        user_id=1,
        action="FILE_BACKUP_STORED",
        entity_type="STORAGE",
        entity_id=1,
        details={"s3_key": key, "user_id": user_id, "reason": reason}
    )
    db.add(audit)
    db.commit()

    return {
        "status": "success",
        "bucket": S3_BUCKET,
        "s3_key": key,
        "uploaded_at": datetime.utcnow().isoformat()
    }


@router.get("/browse", dependencies=[Depends(require_role(["team_lead", "manager", "hod"]))])
def browse_backups():
    """List objects in S3 backup bucket."""
    s3 = get_s3_client()
    res = s3.list_objects_v2(Bucket=S3_BUCKET)
    items = [{"key": obj["Key"], "size": obj["Size"]} for obj in res.get("Contents", [])]
    return {"bucket": S3_BUCKET, "files": items}
