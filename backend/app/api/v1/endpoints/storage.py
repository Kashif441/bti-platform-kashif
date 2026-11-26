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
import uuid
from app.services.audit_service import write_audit as _write_audit
from datetime import datetime, timezone
from typing import Optional, List
import boto3
from botocore.client import Config
from fastapi import APIRouter, Depends, Header, HTTPException, Request, UploadFile, File, Form, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event, commit_with_outbox
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user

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
# Internal endpoint: used by the backend to upload files to MinIO (Docker hostname is fine here).
MINIO_ENDPOINT   = os.getenv("MINIO_ENDPOINT", "http://localhost:9000")
# Public endpoint: used to generate presigned download URLs that browsers must resolve.
# In Docker Compose set MINIO_PUBLIC_ENDPOINT to the host-mapped address
# (e.g. http://localhost:9000 when port 9000 is forwarded to the host).
# Defaults to MINIO_ENDPOINT only as a local-dev convenience; always set it explicitly
# in multi-host or production deployments.
MINIO_PUBLIC_ENDPOINT = os.getenv("MINIO_PUBLIC_ENDPOINT", MINIO_ENDPOINT)
MINIO_ACCESS_KEY = os.getenv("MINIO_ACCESS_KEY", "minioadmin")
MINIO_SECRET_KEY = os.getenv("MINIO_SECRET_KEY", "minioadminpassword")


def get_s3_client_public():
    """S3 client using the browser-reachable MinIO endpoint for presigned download URLs.

    Uses MINIO_PUBLIC_ENDPOINT (defaults to MINIO_ENDPOINT).  Set MINIO_PUBLIC_ENDPOINT
    to the host:port that browsers can reach (e.g. http://localhost:9000 when running
    Docker Compose with port 9000 mapped to the host).
    """
    return boto3.client(
        "s3",
        endpoint_url=MINIO_PUBLIC_ENDPOINT,
        aws_access_key_id=MINIO_ACCESS_KEY,
        aws_secret_access_key=MINIO_SECRET_KEY,
        config=Config(signature_version="s3v4"),
        region_name="us-east-1"
    )


def get_s3_client():
    """Returns a configured boto3 S3 client using the internal MinIO endpoint."""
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


def require_jwt_role(allowed_roles: List[str]):
    """RBAC dependency using verified JWT identity. Raises 403 if role not in allowed_roles."""
    def checker(current_user: User = Depends(get_current_user)):
        if current_user.role.value not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Requires one of roles: {allowed_roles}"
            )
        return current_user
    return checker


_MANAGER_ROLES = ["admin", "it_head"]


def _uploader_identity(form_user_id: str, x_agent_token: Optional[str], authorization: Optional[str], db: Session) -> str:
    """Agent token wins (the token's owner is the user); a logged-in manager may upload for anyone;
    any other logged-in user uploads as themselves. Unauthenticated uploads keep the form value."""
    if x_agent_token:
        from app.api.v1.endpoints.agent import validate_agent_token
        owner = validate_agent_token(x_agent_token, db)
        if not owner:
            raise HTTPException(status_code=401, detail="Invalid or expired agent token")
        return owner
    if authorization and authorization.startswith("Bearer "):
        user = get_current_user(token=authorization.split(" ", 1)[1], db=db)
        return form_user_id if user.role.value in _MANAGER_ROLES and form_user_id else user.email
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Agent token or valid session required for backup upload")


def _owns(entry_user_id: str, user: User) -> bool:
    return entry_user_id in (user.email, str(user.id))


@router.post("/backup", status_code=status.HTTP_201_CREATED)
async def upload_backup(
    file: UploadFile = File(...),
    user_id: str = Form(""),
    reason: str = Form("Endpoint automated backup"),
    db: Session = Depends(get_db),
    x_agent_token: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    """
    POST /api/v1/storage/backup
    Streams an endpoint backup file directly to MinIO S3 and records an AuditLog entry.
    """
    user_id = _uploader_identity(user_id, x_agent_token, authorization, db)
    if not user_id:
        raise HTTPException(status_code=400, detail="user_id is required.")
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

        entry = StorageBackupEntry(
            user_id=str(user_id),
            file_name=clean_filename,
            s3_key=s3_key,
            size_bytes=getattr(file, "size", None),
            action="backup",
            content_type=file.content_type,
        )
        db.add(entry)
        db.commit()

        try:
            numeric_entity_id = int(user_id)
        except (ValueError, TypeError):
            numeric_entity_id = 1

        _write_audit(db, actor=str(user_id), action="FILE_BACKUP_STORED",
                     entity_type="STORAGE", entity_id=numeric_entity_id,
                     detail={"s3_key": s3_key, "user_id": user_id,
                             "reason": reason, "filename": clean_filename,
                             "content_type": file.content_type})
    except Exception as audit_err:
        logger.warning(f"Could not record audit log for storage upload: {audit_err}")
        db.rollback()

    # Publish to ML pipeline so file backup events appear as risk-scored activity.
    # No NormalizedEvent row on this path — normalized_event_id=None in the outbox row.
    _backup_event_id = str(uuid.uuid4())
    _backup_payload = {
        "user_id": user_id,
        "event_id": _backup_event_id,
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
    }
    commit_with_outbox(db, _backup_payload, "storage", str(user_id), _backup_event_id)

    return {
        "status": "success",
        "bucket": S3_BUCKET,
        "s3_key": s3_key,
        "filename": clean_filename,
        "uploaded_at": datetime.now(timezone.utc).isoformat()
    }


def _require_vault_totp(current_user: User, request: Request = None):
    """Verify that the user has an active vault TOTP session in Redis."""
    import redis as redis_lib
    from app.core.config import settings
    r = redis_lib.from_url(settings.REDIS_URL)
    vault_key = f"vault_session:{current_user.id}"
    if not r.exists(vault_key):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="VAULT_TOTP_REQUIRED",
        )
    # Refresh inactivity timer on every vault call
    r.expire(vault_key, 600)


def _log_vault_access(db: Session, user: User, action: str, detail: dict):
    try:
        _write_audit(db, actor=str(user.id), action=action,
                     entity_type="STORAGE", entity_id=user.id, detail=detail)
    except Exception as e:
        logger.warning("Vault AuditLog error: %s", e)


@router.get("/browse")
def browse_backups(
    prefix: Optional[str] = Query(None, description="Optional folder prefix to filter objects"),
    current_user: User = Depends(require_jwt_role(["admin", "it_head"]))
):
    """
    GET /api/v1/storage/browse
    Lists backup artifacts in the MinIO S3 bucket.
    Protected by RBAC: Requires 'admin', 'team_lead', 'manager', or 'it_head' role.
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
            "authorized_role": current_user.role.value
        }
    except Exception as e:
        logger.error(f"S3 browse failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to list S3 objects: {str(e)}"
        )


@router.get("/audit-log", status_code=200)
def get_storage_audit_log(limit: int = 100, db: Session = Depends(get_db), current_user: User = Depends(require_jwt_role(_MANAGER_ROLES))):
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


@router.post("/vault-access")
def vault_access(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None,
):
    """
    POST /api/v1/storage/vault-access
    Called by frontend after TOTP verification to open the vault.
    Sends email notification and logs the access.
    """
    _require_vault_totp(current_user)
    _log_vault_access(db, current_user, "VAULT_OPENED", {
        "ip": request.client.host if request and request.client else "unknown",
    })
    from app.services.email_service import send_vault_access_notification
    ip = request.client.host if request and request.client else "unknown"
    send_vault_access_notification(current_user.email, current_user.full_name, ip)
    return {"message": "Vault access granted."}


@router.get("/my-files")
def my_files(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    GET /api/v1/storage/my-files
    Returns backup entries for the authenticated user. TOTP-gated for employees.
    """
    if current_user.role.value == "employee":
        _require_vault_totp(current_user)
    _log_vault_access(db, current_user, "VAULT_FILES_LISTED", {})

    from app.models.storage import StorageBackupEntry
    from sqlalchemy import or_
    entries = (
        db.query(StorageBackupEntry)
        .filter(or_(
            StorageBackupEntry.user_id == current_user.email,
            StorageBackupEntry.user_id == str(current_user.id),
        ))
        .order_by(StorageBackupEntry.created_at.desc())
        .all()
    )
    return [
        {
            "id":           e.id,
            "file_name":    e.file_name,
            "s3_key":       e.s3_key,
            "size_bytes":   e.size_bytes,
            "content_type": e.content_type,
            "created_at":   e.created_at.isoformat() if e.created_at else None,
        }
        for e in entries
    ]


@router.get("/download/{file_path:path}")
def download_backup(
    file_path: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_jwt_role(["admin", "it_head", "analyst", "employee"])),
):
    """
    GET /api/v1/storage/download/{file_path}
    Generates a secure presigned download URL for the target backup artifact.
    Protected by RBAC: Requires 'admin', 'team_lead', 'manager', or 'it_head' role.
    """
    # Employees must have an active vault TOTP session and may only download their own files
    if current_user.role.value == "employee":
        _require_vault_totp(current_user)
        from app.models.storage import StorageBackupEntry
        entry = db.query(StorageBackupEntry).filter(StorageBackupEntry.s3_key == file_path).first()
        if not entry or not _owns(entry.user_id, current_user):
            raise HTTPException(status_code=403, detail="You can only download your own backed-up files.")
    _log_vault_access(db, current_user, "VAULT_FILE_DOWNLOADED", {"s3_key": file_path})

    s3 = get_s3_client_public()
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
            "authorized_role": current_user.role.value
        }
    except Exception as e:
        logger.error(f"Failed to generate presigned download URL for {file_path}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Download URL generation failed: {str(e)}"
        )


# ── Recovery Request Endpoints ────────────────────────────────────────────────

@router.post("/recovery/request", status_code=status.HTTP_201_CREATED)
def submit_recovery_request(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    POST /api/v1/storage/recovery/request
    Employee submits a recovery request for a backed-up file.
    Body: { file_name, s3_key, reason }
    """
    from app.models.storage import RecoveryRequest
    from app.models.audit import AuditLog

    user_id   = current_user.email
    file_name = str(payload.get("file_name", "")).strip()
    s3_key    = str(payload.get("s3_key", "")).strip()
    reason    = str(payload.get("reason", "File lost or destroyed")).strip()

    if not s3_key:
        raise HTTPException(status_code=400, detail="s3_key is required.")
    if current_user.role.value not in _MANAGER_ROLES:
        from app.models.storage import StorageBackupEntry
        entry = db.query(StorageBackupEntry).filter(StorageBackupEntry.s3_key == s3_key).first()
        if not entry or not _owns(entry.user_id, current_user):
            raise HTTPException(status_code=403, detail="You can only request recovery of your own files.")

    req = RecoveryRequest(
        user_id=user_id,
        file_name=file_name or s3_key.split("/")[-1],
        s3_key=s3_key,
        reason=reason,
    )
    db.add(req)
    db.commit()
    db.refresh(req)
    try:
        _write_audit(db, actor=user_id, action="RECOVERY_REQUEST_SUBMITTED",
                     entity_type="STORAGE", entity_id=req.id,
                     detail={"s3_key": s3_key, "file_name": file_name, "reason": reason})
    except Exception:
        pass
    logger.info(f"Recovery request #{req.id} submitted by {user_id} for {s3_key}")
    return {
        "status": "submitted",
        "request_id": req.id,
        "user_id": user_id,
        "file_name": req.file_name,
        "s3_key": s3_key,
    }


@router.get("/recovery/requests")
def list_recovery_requests(
    status_filter: Optional[str] = Query(None, alias="status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_jwt_role(["admin", "it_head"]))
):
    """
    GET /api/v1/storage/recovery/requests
    Manager/Admin lists all recovery requests (optionally filtered by status).
    """
    from app.models.storage import RecoveryRequest, RecoveryStatus

    q = db.query(RecoveryRequest)
    if status_filter:
        try:
            q = q.filter(RecoveryRequest.status == RecoveryStatus(status_filter))
        except ValueError:
            pass
    rows = q.order_by(RecoveryRequest.created_at.desc()).all()

    return [
        {
            "id":          r.id,
            "user_id":     r.user_id,
            "file_name":   r.file_name,
            "s3_key":      r.s3_key,
            "reason":      r.reason,
            "status":      r.status.value if r.status else "pending",
            "reviewed_by": r.reviewed_by,
            "review_note": r.review_note,
            "created_at":  r.created_at.isoformat() if r.created_at else None,
            "reviewed_at": r.reviewed_at.isoformat() if r.reviewed_at else None,
        }
        for r in rows
    ]


@router.get("/recovery/my-requests")
def my_recovery_requests(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    GET /api/v1/storage/recovery/my-requests
    Employee sees their own recovery requests and their status.
    """
    from app.models.storage import RecoveryRequest

    rows = (
        db.query(RecoveryRequest)
        .filter(RecoveryRequest.user_id == current_user.email)
        .order_by(RecoveryRequest.created_at.desc())
        .all()
    )
    return [
        {
            "id":          r.id,
            "file_name":   r.file_name,
            "s3_key":      r.s3_key,
            "reason":      r.reason,
            "status":      r.status.value if r.status else "pending",
            "review_note": r.review_note,
            "created_at":  r.created_at.isoformat() if r.created_at else None,
            "reviewed_at": r.reviewed_at.isoformat() if r.reviewed_at else None,
        }
        for r in rows
    ]


@router.post("/recovery/{request_id}/approve")
def approve_recovery_request(
    request_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_jwt_role(["admin", "it_head"]))
):
    """
    POST /api/v1/storage/recovery/{request_id}/approve
    Manager/Admin approves a recovery request and generates a download URL.
    Admin can approve their own request (no second approver needed).
    Body: { reviewed_by, note (optional) }
    """
    from app.models.storage import RecoveryRequest, RecoveryStatus
    from app.models.audit import AuditLog

    req = db.query(RecoveryRequest).filter(RecoveryRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    if req.status != RecoveryStatus.pending:
        raise HTTPException(status_code=400, detail=f"Request is already {req.status.value}.")
    if req.user_id == current_user.email and current_user.role.value != "admin":
        raise HTTPException(status_code=403, detail="You cannot approve your own recovery request.")

    reviewed_by = current_user.email
    note        = str(payload.get("note", ""))

    # Generate pre-signed download URL — sent to employee only, never returned to admin
    s3 = get_s3_client_public()
    try:
        download_url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": S3_BUCKET, "Key": req.s3_key},
            ExpiresIn=3600
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not create a download link for this file: {e}")

    req.status      = RecoveryStatus.approved
    req.reviewed_by = reviewed_by
    req.review_note = note
    req.reviewed_at = datetime.now(timezone.utc)
    db.add(req)

    # Email the download link directly to the employee
    from app.services.email_service import _send
    employee = db.query(User).filter(User.email == req.user_id).first()
    if not employee:
        try:
            employee = db.query(User).filter(User.id == int(req.user_id)).first()
        except (ValueError, TypeError):
            employee = None
    employee_email = employee.email if employee else req.user_id
    emailed = _send(
        employee_email,
        "BTI — Your file recovery request has been approved",
        f"""<p>Your recovery request for <b>{req.file_name}</b> has been approved.</p>
        <p><a href="{download_url}" style="background:#0f172a;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:bold;">Download File</a></p>
        <p style="color:#888;font-size:12px;">This link expires in 1 hour. Do not share it.</p>"""
    )

    db.commit()
    logger.info(f"Recovery request #{request_id} approved by {reviewed_by}")
    try:
        _write_audit(db, actor=reviewed_by, action="RECOVERY_REQUEST_APPROVED",
                     entity_type="STORAGE", entity_id=req.id,
                     detail={"s3_key": req.s3_key, "user_id": req.user_id, "note": note},
                     before={"status": "pending"}, after={"status": "approved"})
    except Exception:
        pass
    return {
        "status":     "approved",
        "request_id": request_id,
        "emailed":    emailed,
        "message":    (f"Approved. A download link was emailed to {employee_email}." if emailed else
                       f"Approved, but the email to {employee_email} could not be sent. "
                       "They can still download the file from their My Recovery Requests tab."),
    }


@router.post("/recovery/{request_id}/reject")
def reject_recovery_request(
    request_id: int,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_jwt_role(["admin", "it_head"]))
):
    """
    POST /api/v1/storage/recovery/{request_id}/reject
    Manager/Admin rejects a recovery request with a reason.
    Body: { reviewed_by, note }
    """
    from app.models.storage import RecoveryRequest, RecoveryStatus
    from app.models.audit import AuditLog

    req = db.query(RecoveryRequest).filter(RecoveryRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    if req.status != RecoveryStatus.pending:
        raise HTTPException(status_code=400, detail=f"Request is already {req.status.value}.")

    reviewed_by = current_user.email
    note        = str(payload.get("note", ""))

    req.status      = RecoveryStatus.rejected
    req.reviewed_by = reviewed_by
    req.review_note = note
    req.reviewed_at = datetime.now(timezone.utc)
    db.add(req)

    db.commit()
    logger.info(f"Recovery request #{request_id} rejected by {reviewed_by}")
    try:
        _write_audit(db, actor=reviewed_by, action="RECOVERY_REQUEST_REJECTED",
                     entity_type="STORAGE", entity_id=req.id,
                     detail={"s3_key": req.s3_key, "user_id": req.user_id, "note": note},
                     before={"status": "pending"}, after={"status": "rejected"})
    except Exception:
        pass
    return {"status": "rejected", "request_id": request_id}


@router.get("/recovery/{request_id}/download-link")
def recovery_download_link(
    request_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    GET /api/v1/storage/recovery/{request_id}/download-link
    Generates a fresh presigned download URL for an approved recovery request.
    Only the original requester can fetch it.
    """
    from app.models.storage import RecoveryRequest, RecoveryStatus

    req = db.query(RecoveryRequest).filter(RecoveryRequest.id == request_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="Recovery request not found.")
    if req.user_id != current_user.email:
        raise HTTPException(status_code=403, detail="Access denied.")
    if req.status != RecoveryStatus.approved:
        raise HTTPException(status_code=400, detail="Request is not approved yet.")

    try:
        s3 = get_s3_client_public()
        url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": S3_BUCKET, "Key": req.s3_key},
            ExpiresIn=3600,
        )
        return {"download_url": url, "file_name": req.file_name, "expires_in": 3600}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not generate download link: {e}")
