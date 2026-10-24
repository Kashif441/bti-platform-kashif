"""
connectors/gmail.py
Gmail connector — activity feed endpoint for frontend panels.
"""
import logging
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.event import NormalizedEvent
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_activity_viewer

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector — Gmail"])


@router.get("/gmail/activity/{user_id}")
async def get_gmail_activity(user_id: str, limit: int = 20, db: Session = Depends(get_db),
                             current_user: User = Depends(get_current_user)):
    """Return recent email activity events for a user."""
    require_activity_viewer(current_user, user_id)
    events = (
        db.query(NormalizedEvent)
        .filter(NormalizedEvent.user_id == user_id,
                NormalizedEvent.event_type == "email_activity")
        .order_by(NormalizedEvent.timestamp.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id":                  e.id,
            "emails_sent":         (e.detail or {}).get("emails_sent",        0),
            "emails_after_hours":  (e.detail or {}).get("emails_after_hours", 0),
            "avg_attachments":     (e.detail or {}).get("avg_attachments",    0),
            "timestamp":           e.timestamp.isoformat() if e.timestamp else None,
        }
        for e in events
    ]
