"""
services/connector_utils.py
Shared helper called by each webhook endpoint to record activity.
"""
from datetime import datetime
from sqlalchemy.orm import Session


def touch_connector(db: Session, connector_id: str) -> None:
    """Update last_event_at; promote 'configured' → 'connected' on first real event."""
    try:
        from app.models.connector import ConnectorConfig
        cfg = db.query(ConnectorConfig).filter(ConnectorConfig.connector_id == connector_id).first()
        if cfg:
            cfg.last_event_at = datetime.utcnow()
            if cfg.status in ("configured", "disconnected"):
                cfg.status = "connected"
            db.commit()
    except Exception:
        pass  # never break a live webhook because of tracking
