"""
connectors/gdrive.py
Google Drive connector — two modes:

1. PUSH (webhook): Google Drive sends a notification when a watched file changes.
   Set up via Drive API: files.watch() → points to /connectors/gdrive/push
   Note: Requires a public HTTPS URL + Google Cloud project.

2. POLL (script trigger): Call POST /connectors/gdrive/activity with a structured
   payload from the polling script (gdrive_poller.py).

Setup for push notifications:
  - Google Cloud Console → Enable Drive API
  - Service account with domain-wide delegation
  - Call drive.files.watch() with address: https://<host>/api/v1/connectors/gdrive/push
"""
import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event, commit_with_outbox
from app.models.event import NormalizedEvent
from app.services.connector_utils import touch_connector, require_connector_secret

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector — Google Drive"])

_MIME_RISK = {
    "application/vnd.google-apps.spreadsheet": "TIER1",
    "application/vnd.google-apps.document":    "TIER2",
    "application/pdf":                         "TIER1",
    "application/zip":                         "TIER1",
}


def _after_hours() -> bool:
    h = datetime.now(timezone.utc).hour
    return h < 8 or h >= 18


# ── Push notification handler (from Google Drive API watch) ──────────────────

@router.post("/gdrive/push", status_code=200)
async def gdrive_push_notification(
    request: Request,
    x_goog_resource_state: str = Header(default="", alias="X-Goog-Resource-State"),
    x_goog_channel_id: str = Header(default="", alias="X-Goog-Channel-Id"),
    x_goog_resource_id: str = Header(default="", alias="X-Goog-Resource-Id"),
    x_goog_channel_token: str = Header(default="", alias="X-Goog-Channel-Token"),
    db: Session = Depends(get_db),
):
    """
    Google Drive sends a minimal notification — no file details included.
    Use this to trigger a poll from your gdrive_poller.py script.
    The poller then calls /gdrive/activity with full details.
    """
    require_connector_secret(db, "gdrive", x_goog_channel_token)
    if x_goog_resource_state == "sync":
        return {"status": "sync_ack"}

    logger.info(f"GDrive push: state={x_goog_resource_state} channel={x_goog_channel_id}")
    return {"status": "received", "state": x_goog_resource_state}


# ── Activity report (from polling script or manual shipper) ──────────────────

@router.post("/gdrive/activity", status_code=202)
async def gdrive_activity(payload: dict, db: Session = Depends(get_db),
                          x_webhook_secret: str = Header(default="", alias="X-Webhook-Secret")):
    require_connector_secret(db, "gdrive", x_webhook_secret)
    """
    Accept structured Drive activity from the polling script.
    Expected payload:
    {
        "user_email": "john@company.com",
        "user_id": "john",
        "action": "edit" | "view" | "download" | "share" | "delete",
        "file_name": "Q4_Budget.xlsx",
        "file_id": "1BxiM...",
        "mime_type": "application/vnd.google-apps.spreadsheet",
        "shared_externally": false,
        "shared_with": ["external@gmail.com"],
        "file_size_bytes": 204800
    }
    """
    user_id = payload.get("user_id") or payload.get("user_email", "unknown").split("@")[0]
    action = (payload.get("action") or "view").upper()
    file_name = payload.get("file_name", "")
    mime_type = payload.get("mime_type", "")
    shared_externally = bool(payload.get("shared_externally", False))
    shared_with = payload.get("shared_with", [])
    file_size = int(payload.get("file_size_bytes", 0))
    after_hrs = _after_hours()

    asset_tier = _MIME_RISK.get(mime_type, "TIER2")
    if shared_externally:
        asset_tier = "TIER1"

    features = {
        "file_copy_count":       int(action in ("DOWNLOAD", "COPY")),
        "file_share_count":      int(action == "SHARE"),
        "external_share_count":  int(shared_externally),
        "external_share_targets": len(shared_with),
        "http_upload_bytes":     file_size if action in ("UPLOAD", "EDIT") else 0,
        "after_hours_file_op":   int(after_hrs),
    }

    _event_id = str(uuid.uuid4())
    event = NormalizedEvent(
        source="gdrive",
        event_id=_event_id,
        user_id=user_id,
        event_type="file_access",
        action_type=action,
        resource_accessed=file_name[:255] if file_name else None,
        bytes_transferred=file_size,
        detail={
            "mime_type": mime_type,
            "file_id": payload.get("file_id", ""),
            "shared_externally": shared_externally,
            "shared_with": shared_with,
            "user_email": payload.get("user_email", ""),
        },
    )
    db.add(event)
    db.flush()
    commit_with_outbox(db, {
        "user_id":  user_id,
        "event_id": _event_id,
        "features": features,
        "context_indicators": {
            "is_after_hours_access": after_hrs,
            "has_recent_data_exfil_alert": shared_externally,
        },
        "event_type": "file_access",
        "asset_tier": asset_tier,
    }, "gdrive", user_id, _event_id, event.id)
    db.refresh(event)

    touch_connector(db, "gdrive")
    logger.info(f"GDrive [{action}] user={user_id} file={file_name} event_id={event.id}")
    return {"status": "accepted", "event_id": event.id}
