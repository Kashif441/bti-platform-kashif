"""
connectors/slack.py
Handles real Slack Events API payloads.
Slack requires a URL verification challenge on first setup.
Configure in api.slack.com → Event Subscriptions → Request URL: http://<host>/api/v1/connectors/slack
Subscribe to: message.channels, file_shared, member_joined_channel
"""
import hashlib
import hmac
import logging
import os
from datetime import datetime, timezone

from fastapi import APIRouter, Header, Request, HTTPException, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event
from app.models.event import NormalizedEvent
from app.services.connector_utils import touch_connector

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector — Slack"])

SLACK_SIGNING_SECRET = os.getenv("SLACK_SIGNING_SECRET", "")


async def _verify_slack_signature(request: Request):
    """Verify Slack request signature to prevent spoofing."""
    if not SLACK_SIGNING_SECRET:
        return  # skip verification if secret not configured

    ts = request.headers.get("X-Slack-Request-Timestamp", "")
    sig = request.headers.get("X-Slack-Signature", "")
    body = (await request.body()).decode("utf-8")

    base = f"v0:{ts}:{body}"
    expected = "v0=" + hmac.new(
        SLACK_SIGNING_SECRET.encode(),
        base.encode(),
        hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(expected, sig):
        raise HTTPException(status_code=403, detail="Invalid Slack signature")


def _after_hours(ts_str: str) -> bool:
    try:
        dt = datetime.fromtimestamp(float(ts_str), tz=timezone.utc)
        return dt.hour < 8 or dt.hour >= 18
    except Exception:
        return False


@router.post("/slack", status_code=200)
async def slack_webhook(request: Request, db: Session = Depends(get_db)):
    payload = await request.json()

    # ── URL Verification (Slack sends this on first setup) ────────────────────
    if payload.get("type") == "url_verification":
        return {"challenge": payload["challenge"]}

    if payload.get("type") != "event_callback":
        return {"status": "ignored"}

    event = payload.get("event", {})
    event_type = event.get("type", "")
    team_id = payload.get("team_id", "")

    # Resolve user_id — Slack user IDs look like U0123ABC
    user_id = event.get("user") or event.get("bot_id") or "unknown"
    ts = event.get("ts", "0")
    after_hrs = _after_hours(ts)
    channel = event.get("channel", "")

    # ── message event ─────────────────────────────────────────────────────────
    if event_type == "message" and not event.get("subtype"):
        text = event.get("text", "")
        word_count = len(text.split())

        features = {
            "message_count": 1,
            "message_length": word_count,
            "after_hours_message": int(after_hrs),
        }
        action = "MESSAGE"
        resource = channel

    # ── file_shared event ─────────────────────────────────────────────────────
    elif event_type == "file_shared":
        file_id = event.get("file_id", "")
        features = {
            "file_share_count": 1,
            "after_hours_message": int(after_hrs),
        }
        action = "FILE_SHARE"
        resource = file_id

    # ── member_joined_channel ─────────────────────────────────────────────────
    elif event_type == "member_joined_channel":
        features = {"channel_join_count": 1}
        action = "CHANNEL_JOIN"
        resource = channel

    else:
        return {"status": "ignored", "reason": f"unhandled event type: {event_type}"}

    db_event = NormalizedEvent(
        user_id=user_id,
        event_type="message_activity",
        action_type=action,
        resource_accessed=resource[:255] if resource else None,
        detail={"team_id": team_id, "channel": channel, "slack_event_type": event_type},
    )
    db.add(db_event)
    db.commit()
    db.refresh(db_event)

    publish_event({
        "user_id": user_id,
        "features": features,
        "context_indicators": {"is_after_hours_access": after_hrs},
        "event_type": "message_activity",
        "asset_tier": "TIER3",
    })

    touch_connector(db, "slack")
    logger.info(f"Slack [{event_type}] user={user_id} event_id={db_event.id}")
    return {"status": "accepted", "event_id": db_event.id}
