"""
connectors/jira.py
Handles real Jira webhook payloads.
Configure in Jira: Settings → System → WebHooks
URL: http://<host>/api/v1/connectors/jira
Events: Issue created, Issue updated, Issue deleted, Comment created
"""
import logging
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.connector_utils import touch_connector, require_connector_secret
from app.core.rabbitmq import publish_event, commit_with_outbox
from app.models.event import NormalizedEvent

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector - Jira"])


def _after_hours() -> bool:
    h = datetime.now(timezone.utc).hour
    return h < 8 or h >= 18


@router.post("/jira", status_code=202)
async def jira_webhook(
    payload: dict,
    secret: Optional[str] = Query(None),
    x_webhook_secret: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    # Jira's webhook UI cannot add custom headers, so the secret may come as ?secret=
    require_connector_secret(db, "jira", x_webhook_secret or secret)
    webhook_event = payload.get("webhookEvent", "")

    # ── Extract user ──────────────────────────────────────────────────────────
    user_obj = payload.get("user") or {}
    user_id = (
        user_obj.get("name") or
        user_obj.get("accountId") or
        user_obj.get("displayName") or
        "unknown"
    )

    # ── Extract issue details ─────────────────────────────────────────────────
    issue = payload.get("issue") or {}
    issue_fields = issue.get("fields") or {}
    issue_key = issue.get("key", "")
    project_key = (issue_fields.get("project") or {}).get("key", "")
    priority = (issue_fields.get("priority") or {}).get("name", "Medium")
    issue_type = (issue_fields.get("issuetype") or {}).get("name", "")

    after_hrs = _after_hours()

    priority_score = {"Highest": 5, "High": 4, "Medium": 3, "Low": 2, "Lowest": 1}.get(priority, 3)

    # ── Issue created ─────────────────────────────────────────────────────────
    if "issue_created" in webhook_event:
        features = {
            "ticket_create_count": 1,
            "high_priority_tickets": int(priority_score >= 4),
            "after_hours_ticket": int(after_hrs),
        }
        action = "ISSUE_CREATED"

    # ── Issue updated ─────────────────────────────────────────────────────────
    elif "issue_updated" in webhook_event:
        changelog = payload.get("changelog") or {}
        items = changelog.get("items") or []
        status_change = any(i.get("field") == "status" for i in items)
        features = {
            "ticket_update_count": 1,
            "status_change_count": int(status_change),
            "after_hours_ticket": int(after_hrs),
        }
        action = "ISSUE_UPDATED"

    # ── Issue deleted ─────────────────────────────────────────────────────────
    elif "issue_deleted" in webhook_event:
        features = {
            "ticket_delete_count": 1,
            "after_hours_ticket": int(after_hrs),
        }
        action = "ISSUE_DELETED"

    # ── Comment created ───────────────────────────────────────────────────────
    elif "comment_created" in webhook_event:
        comment = payload.get("comment") or {}
        comment_author = (comment.get("author") or {}).get("name") or user_id
        user_id = comment_author
        features = {
            "comment_count": 1,
            "after_hours_ticket": int(after_hrs),
        }
        action = "COMMENT_CREATED"

    else:
        return {"status": "ignored", "reason": f"unhandled event: {webhook_event}"}

    _event_id = str(uuid.uuid4())
    event = NormalizedEvent(
        source="jira",
        event_id=_event_id,
        user_id=user_id,
        event_type="ticket_activity",
        action_type=action,
        resource_accessed=issue_key[:255] if issue_key else None,
        detail={
            "webhook_event": webhook_event,
            "project": project_key,
            "issue_type": issue_type,
            "priority": priority,
        },
    )
    db.add(event)
    db.flush()
    commit_with_outbox(db, {
        "user_id":  user_id,
        "event_id": _event_id,
        "features": features,
        "context_indicators": {"is_after_hours_access": after_hrs},
        "event_type": "ticket_activity",
        "asset_tier": "TIER3",
    }, "jira", user_id, _event_id, event.id)
    db.refresh(event)

    touch_connector(db, "jira")
    logger.info(f"Jira [{webhook_event}] user={user_id} issue={issue_key} event_id={event.id}")
    return {"status": "accepted", "event_id": event.id, "issue": issue_key}
