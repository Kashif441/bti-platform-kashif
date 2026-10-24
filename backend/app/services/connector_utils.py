"""
services/connector_utils.py
Shared helpers for connector webhooks: secret verification against the secret saved on the
Connectors page, and activity tracking.
"""
import hmac
from datetime import datetime
from typing import Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session


def connector_secret(db: Session, connector_id: str) -> Optional[str]:
    """The active secret for a connector, or None when it is disconnected."""
    from app.models.connector import ConnectorConfig
    cfg = db.query(ConnectorConfig).filter(ConnectorConfig.connector_id == connector_id).first()
    if not cfg or cfg.status == "disconnected":
        return None
    return (cfg.credentials or {}).get("webhook_secret") or None


def require_connector_secret(db: Session, connector_id: str, provided: Optional[str]) -> str:
    """Reject the call unless the connector is enabled and `provided` equals its secret."""
    secret = connector_secret(db, connector_id)
    if not secret:
        raise HTTPException(status_code=403, detail=f"The {connector_id} connector is not enabled.")
    if not provided or not hmac.compare_digest(provided.encode(), secret.encode()):
        raise HTTPException(status_code=403, detail="Invalid webhook secret.")
    return secret


def touch_connector(db: Session, connector_id: str) -> None:
    """Update last_event_at; promote 'configured' → 'connected' on first real event."""
    try:
        from app.models.connector import ConnectorConfig
        cfg = db.query(ConnectorConfig).filter(ConnectorConfig.connector_id == connector_id).first()
        if cfg:
            cfg.last_event_at = datetime.utcnow()
            if cfg.status == "configured":
                cfg.status = "connected"
            db.commit()
    except Exception:
        db.rollback()
