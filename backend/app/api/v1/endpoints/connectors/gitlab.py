"""
connectors/gitlab.py
Handles real GitLab webhook payloads:
  Push events, Merge Request events, Tag Push events.
Configure in GitLab: Settings → Webhooks → URL: http://<host>/api/v1/connectors/gitlab
Secret token header: X-Gitlab-Token
"""
import hashlib
import hmac
import logging
import os
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Header, HTTPException, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event, commit_with_outbox
from app.models.event import NormalizedEvent
from app.services.connector_utils import touch_connector, require_connector_secret

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Connector - GitLab"])

def _after_hours(dt: datetime) -> bool:
    return dt.hour < 8 or dt.hour >= 18


@router.post("/gitlab", status_code=202)
async def gitlab_webhook(
    payload: dict,
    x_gitlab_token: str = Header(default="", alias="X-Gitlab-Token"),
    db: Session = Depends(get_db),
):
    require_connector_secret(db, "gitlab", x_gitlab_token)

    kind = payload.get("object_kind", "push")

    # ── Extract user ──────────────────────────────────────────────────────────
    user_id = (
        payload.get("user_username") or
        payload.get("user_login") or
        (payload.get("user") or {}).get("username") or
        "unknown"
    )

    now = datetime.now(timezone.utc)
    after_hrs = _after_hours(now)

    # ── Push event ────────────────────────────────────────────────────────────
    if kind == "push":
        commits = payload.get("commits", [])
        commit_count = payload.get("total_commits_count", len(commits))
        repo = (payload.get("project") or {}).get("name", "")
        branch = payload.get("ref", "").replace("refs/heads/", "")

        # Count files changed across all commits
        files_added = sum(len(c.get("added", [])) for c in commits)
        files_modified = sum(len(c.get("modified", [])) for c in commits)
        files_removed = sum(len(c.get("removed", [])) for c in commits)
        total_files = files_added + files_modified + files_removed

        features = {
            "code_commits": commit_count,
            "files_changed": total_files,
            "files_added": files_added,
            "files_modified": files_modified,
            "files_removed": files_removed,
            "after_hours_commit": int(after_hrs),
            "repo_push_count": 1,
        }
        action = "PUSH"
        resource = f"{repo}/{branch}"

    # ── Merge Request event ───────────────────────────────────────────────────
    elif kind == "merge_request":
        attrs = payload.get("object_attributes", {})
        repo = (payload.get("project") or {}).get("name", "")
        state = attrs.get("state", "opened")
        source_branch = attrs.get("source_branch", "")

        features = {
            "merge_request_count": 1,
            "after_hours_commit": int(after_hrs),
            "merge_state": 1 if state == "merged" else 0,
        }
        action = f"MR_{state.upper()}"
        resource = f"{repo}/{source_branch}"

    # ── Tag Push ──────────────────────────────────────────────────────────────
    elif kind == "tag_push":
        repo = (payload.get("project") or {}).get("name", "")
        tag = payload.get("ref", "").replace("refs/tags/", "")
        features = {"tag_push_count": 1, "after_hours_commit": int(after_hrs)}
        action = "TAG_PUSH"
        resource = f"{repo}/{tag}"

    else:
        return {"status": "ignored", "reason": f"unhandled event kind: {kind}"}

    _event_id = str(uuid.uuid4())
    event = NormalizedEvent(
        source="gitlab",
        event_id=_event_id,
        user_id=user_id,
        event_type="code_commit",
        action_type=action,
        resource_accessed=resource[:255] if resource else None,
        detail={"kind": kind, "host": payload.get("repository", {}).get("homepage", "")},
    )
    db.add(event)
    db.flush()
    commit_with_outbox(db, {
        "user_id":  user_id,
        "event_id": _event_id,
        "features": features,
        "context_indicators": {"is_after_hours_access": after_hrs},
        "event_type": "code_commit",
        "asset_tier": "TIER2",
    }, "gitlab", user_id, _event_id, event.id)
    db.refresh(event)

    touch_connector(db, "gitlab")
    logger.info(f"GitLab [{kind}] user={user_id} event_id={event.id}")
    return {"status": "accepted", "event_id": event.id, "kind": kind}
