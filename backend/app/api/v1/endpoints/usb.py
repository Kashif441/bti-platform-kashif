"""
app/api/v1/endpoints/usb.py
USB Activity Log - returns insert/eject events and file copy log per user.
Includes an SSE stream so the frontend gets instant push updates.
"""
import asyncio
import json
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_activity_viewer

router = APIRouter(tags=["USB Activity"])

# In-memory pub/sub: user_id -> list of asyncio.Queue
_usb_subscribers: dict = {}


def notify_usb_event(user_id: str, event: dict):
    """Push a USB event to all SSE subscribers. Must be called from async context (event loop)."""
    for q in list(_usb_subscribers.get(user_id, [])):
        q.put_nowait(event)


@router.get("/stream/{user_id}")
async def stream_usb(user_id: str, current_user: User = Depends(get_current_user)):
    """SSE endpoint - frontend connects once and receives instant USB event pushes."""
    require_activity_viewer(current_user, user_id)
    q: asyncio.Queue = asyncio.Queue()
    _usb_subscribers.setdefault(user_id, []).append(q)

    async def generator():
        try:
            yield 'data: {"type":"connected"}\n\n'
            while True:
                try:
                    event = await asyncio.wait_for(q.get(), timeout=25)
                    yield f"data: {json.dumps(event)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            subs = _usb_subscribers.get(user_id, [])
            if q in subs:
                subs.remove(q)

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/activity/{user_id}")
def get_usb_activity(user_id: str, db: Session = Depends(get_db),
                      current_user: User = Depends(get_current_user)):
    """
    Returns USB sessions for a user grouped by drive letter.
    Each session shows: inserted_at, files copied in/out, ejected_at.
    """
    require_activity_viewer(current_user, user_id)
    rows = db.execute(text("""
        SELECT
            event_type,
            action_type,
            detail,
            resource_accessed,
            bytes_transferred,
            timestamp
        FROM normalized_events
        WHERE user_id = :uid
          AND event_type IN ('usb_device', 'usb_file_copy')
        ORDER BY timestamp ASC
    """), {"uid": user_id}).fetchall()

    sessions = {}   # key → session dict

    for row in rows:
        detail  = row.detail or {}
        drive   = detail.get("drive_letter", "?:\\")
        ts      = row.timestamp.isoformat() if row.timestamp else ""

        if row.action_type == "device_insert":
            key = f"{drive}_{ts}"
            sessions[key] = {
                "drive":       drive,
                "device_name": detail.get("device_name", f"USB Drive ({drive})"),
                "inserted_at": ts,
                "ejected_at":  None,
                "files":       []
            }
            sessions[f"_cur_{drive}"] = key

        elif row.action_type == "device_remove":
            key = sessions.get(f"_cur_{drive}")
            if key and key in sessions:
                sessions[key]["ejected_at"] = ts

        elif row.action_type in ("copy_to_usb", "remove_from_usb", "usb_file_deleted", "copy_from_usb"):
            key = sessions.get(f"_cur_{drive}")
            if key and key in sessions:
                sessions[key]["files"].append({
                    "file_name":       detail.get("file_name", row.resource_accessed or "unknown"),
                    "file_path":       detail.get("file_path", ""),
                    "destination_path": detail.get("destination_path", ""),
                    "file_size_bytes": detail.get("file_size_bytes", row.bytes_transferred or 0),
                    "direction":       detail.get("direction", "OUT"),
                    "action":          row.action_type,
                    "timestamp":       ts
                })

    result = [v for k, v in sessions.items() if not k.startswith("_cur_")]
    result.sort(key=lambda s: s["inserted_at"], reverse=True)
    return result
