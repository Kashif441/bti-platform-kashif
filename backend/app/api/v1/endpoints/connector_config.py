"""
api/v1/endpoints/connector_config.py
Connector management — webhook URL + secret approach.
User copies the webhook URL and secret into their external service (GitLab, Slack, Jira, etc.)
No credentials are stored in BTI.
"""
import logging
import os
import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.connector import ConnectorConfig
from app.models.event import NormalizedEvent
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, MANAGER_ROLES


def _require_manager(current_user: User = Depends(get_current_user)) -> User:
    require_roles(current_user, MANAGER_ROLES)
    return current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector Management"])


def _get_public_url() -> str:
    """Return BTI_PUBLIC_URL from env, or auto-discover from ngrok API."""
    explicit = os.getenv("BTI_PUBLIC_URL", "").strip()
    if explicit:
        return explicit.rstrip("/")
    # Try ngrok container (same Docker network) then localhost
    for ngrok_api in ("http://ngrok:4040/api/tunnels", "http://localhost:4040/api/tunnels"):
        try:
            import httpx
            r = httpx.get(ngrok_api, timeout=2)
            tunnels = r.json().get("tunnels", [])
            for t in tunnels:
                if t.get("proto") == "https":
                    return t["public_url"].rstrip("/") + "/api/v1"
            for t in tunnels:
                if t.get("proto") == "http":
                    return t["public_url"].rstrip("/") + "/api/v1"
        except Exception:
            continue
    return "http://localhost:8000/api/v1"

CONNECTOR_WEBHOOK_PATHS = {
    "gitlab": "/connectors/gitlab",
    "slack":  "/connectors/slack",
    "jira":   "/connectors/jira",
    "gdrive": "/connectors/gdrive/push",
    "vpn":    "/connectors/vpn/webhook",
}

CONNECTOR_EVENT_TYPES = {
    "vpn":    "vpn_connection",
    "gitlab": "code_commit",
    "gdrive": "file_access",
    "jira":   "ticket_activity",
    "slack":  "message_activity",
}


def _get_or_create(db: Session, connector_id: str) -> ConnectorConfig:
    cfg = db.query(ConnectorConfig).filter(ConnectorConfig.connector_id == connector_id).first()
    if not cfg:
        cfg = ConnectorConfig(connector_id=connector_id, status="disconnected")
        db.add(cfg)
        db.flush()
    return cfg


def _events_today(db: Session, event_type: str) -> int:
    try:
        return db.execute(
            text("SELECT COUNT(*) FROM normalized_events WHERE event_type=:t AND DATE(timestamp)=CURRENT_DATE"),
            {"t": event_type},
        ).scalar() or 0
    except Exception:
        return 0


def _last_event_time(db: Session, event_type: str):
    row = (
        db.query(NormalizedEvent.timestamp)
        .filter(NormalizedEvent.event_type == event_type)
        .order_by(NormalizedEvent.timestamp.desc())
        .first()
    )
    return row[0].isoformat() if row else None


# ── GET /connectors/config ────────────────────────────────────────────────────

@router.get("/config")
def get_all_configs(db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
    base = _get_public_url()
    configs = {c.connector_id: c for c in db.query(ConnectorConfig).all()}
    result = []
    for cid, event_type in CONNECTOR_EVENT_TYPES.items():
        cfg = configs.get(cid)
        creds = cfg.credentials or {} if cfg else {}
        result.append({
            "connector_id":  cid,
            "status":        cfg.status if cfg else "disconnected",
            "webhook_url":   f"{base}{CONNECTOR_WEBHOOK_PATHS[cid]}",
            "webhook_secret": creds.get("webhook_secret", ""),
            "last_event_at": cfg.last_event_at.isoformat() if cfg and cfg.last_event_at else None,
            "connected_at":  cfg.connected_at.isoformat() if cfg and cfg.connected_at else None,
            "error_message": cfg.error_message if cfg else None,
            "events_today":  _events_today(db, event_type),
            "last_event":    _last_event_time(db, event_type),
        })
    return result


# ── POST /connectors/{id}/connect ─────────────────────────────────────────────

@router.post("/{connector_id}/connect")
def connect_connector(connector_id: str, body: dict, db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
    """
    Save a webhook secret for this connector and mark it as configured.
    User then pastes the webhook URL + secret into their external service.
    """
    if connector_id not in CONNECTOR_WEBHOOK_PATHS:
        raise HTTPException(status_code=404, detail=f"Unknown connector '{connector_id}'")

    secret = (body.get("webhook_secret") or "").strip() or secrets.token_hex(20)
    if len(secret) < 12:
        raise HTTPException(status_code=422, detail="Use a secret of at least 12 characters, or leave it blank to generate one.")
    base = _get_public_url()

    cfg = _get_or_create(db, connector_id)
    cfg.credentials   = {"webhook_secret": secret}
    cfg.status        = "configured"
    cfg.connected_at  = datetime.utcnow()
    cfg.error_message = None
    cfg.webhook_url   = f"{base}{CONNECTOR_WEBHOOK_PATHS[connector_id]}"
    db.commit()

    return {
        "connector_id":   connector_id,
        "status":         "configured",
        "webhook_url":    cfg.webhook_url,
        "webhook_secret": secret,
    }


# ── DELETE /connectors/{id} ───────────────────────────────────────────────────

@router.delete("/{connector_id}")
def disconnect_connector(connector_id: str, db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
    cfg = db.query(ConnectorConfig).filter(ConnectorConfig.connector_id == connector_id).first()
    if not cfg:
        return {"status": "already_disconnected"}
    cfg.status        = "disconnected"
    cfg.credentials   = None
    cfg.webhook_id    = None
    cfg.error_message = None
    cfg.connected_at  = None
    db.commit()
    return {"status": "disconnected", "connector_id": connector_id}
