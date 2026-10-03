"""
app/api/v1/endpoints/ingestion.py
M1 Ingestion Pipeline — event submission, connector webhooks, CERT v4.2 bulk import.
"""
import csv
import io
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, status
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event
from app.models.event import NormalizedEvent
from app.api.v1.endpoints.usb import notify_usb_event

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Ingestion — M1"])

# ── connector source → event_type normalisation ──────────────────────────────
_SOURCE_EVENT_TYPE = {
    "vpn":    "vpn_connection",
    "gitlab": "code_commit",
    "gdrive": "file_access",
    "jira":   "ticket_activity",
    "slack":  "message_activity",
}

_ACTIVITY_MAP = {
    # CERT v4.2 activity values → our event_type
    "logon":        "user_logon",
    "logoff":       "user_logoff",
    "email":        "email_activity",
    "file":         "file_access",
    "device":       "usb_device",
    "http":         "http_activity",
    "browsing":     "http_activity",
    "copy":         "file_copy",
    "print":        "file_print",
}


@router.get("/status", status_code=200)
def get_ingestion_status(db: Session = Depends(get_db)):
    try:
        today_count = db.execute(
            text("SELECT COUNT(*) FROM normalized_events WHERE DATE(timestamp) = CURRENT_DATE")
        ).scalar() or 0
        total = db.query(func.count(NormalizedEvent.id)).scalar() or 0
    except Exception:
        today_count, total = 0, 0

    # Read real connector status from DB
    connector_statuses = {"vpn": "offline", "gdrive": "offline", "gitlab": "offline", "jira": "offline", "slack": "offline"}
    try:
        from app.models.connector import ConnectorConfig
        configs = db.query(ConnectorConfig).all()
        for cfg in configs:
            if cfg.connector_id in connector_statuses:
                connector_statuses[cfg.connector_id] = "online" if cfg.status in ("connected", "configured") else "offline"
    except Exception:
        pass

    return {
        "status": "healthy",
        "pipeline": "running",
        "connectors": connector_statuses,
        "events_processed_today": int(today_count),
        "total_events": int(total),
        "queue_depth": 0,
    }


@router.post("/events", status_code=202)
async def ingest_event(payload: dict, db: Session = Depends(get_db)):
    """Accept a raw event, persist + publish to ML pipeline queue."""
    user_id = str(payload.get("user_id", "UNKNOWN"))

    # Merge detail + metadata into the detail JSONB column for later querying
    detail_data = {}
    if payload.get("detail"):
        detail_data.update(payload["detail"])
    if payload.get("metadata"):
        detail_data.update(payload["metadata"])
    if payload.get("device_name"):
        detail_data["device_name"] = payload["device_name"]

    # For email events, persist key features into detail so the UI can query them
    features = payload.get("features", {})
    if payload.get("event_type") == "email_activity":
        detail_data["emails_sent"]        = features.get("emails_sent", 0)
        detail_data["emails_after_hours"] = features.get("emails_after_hours", 0)
        detail_data["avg_attachments"]    = features.get("avg_attachments", 0.0)

    event = NormalizedEvent(
        user_id=user_id,
        event_type=payload.get("event_type", "unknown"),
        action_type=payload.get("action_type"),
        resource_accessed=payload.get("resource") or payload.get("resource_accessed"),
        destination_ip=payload.get("ip_address"),
        bytes_transferred=int(payload.get("bytes_transferred", 0)),
        detail=detail_data if detail_data else None,
    )
    db.add(event)
    db.commit()
    db.refresh(event)

    publish_event({
        "user_id":            user_id,
        "features":           payload.get("features", {}),
        "context_indicators": payload.get("context_indicators", {}),
        "event_type":         payload.get("event_type", "unknown"),
        "asset_tier":         payload.get("asset_tier", "TIER2"),
        "sequence":           payload.get("sequence"),
    })

    # Push instant SSE notification for USB events
    if event.event_type in ("usb_device", "usb_file_copy"):
        notify_usb_event(user_id, {
            "event_type": event.event_type,
            "action_type": event.action_type,
            "detail": detail_data,
            "timestamp": event.timestamp.isoformat() if event.timestamp else None,
        })

    logger.info(f"Ingested event id={event.id} for user={user_id}")
    return {"status": "accepted", "event_id": event.id}


@router.post("/logs/{source}", status_code=202)
def ingest_connector_log(source: str, payload: dict, db: Session = Depends(get_db)):
    """
    POST /ingestion/logs/{source}
    Connector webhook for VPN, GitLab, GDrive, Jira, Slack.
    Normalises source-specific payload → NormalizedEvent → ML pipeline.
    """
    source = source.lower()
    if source not in _SOURCE_EVENT_TYPE:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown source '{source}'. Valid: {list(_SOURCE_EVENT_TYPE)}",
        )

    # Extract common fields — connectors may use different field names
    user_id = str(
        payload.get("user_id") or
        payload.get("user") or
        payload.get("author") or
        payload.get("actor") or
        "UNKNOWN"
    )
    resource = (
        payload.get("resource") or payload.get("path") or
        payload.get("repo") or payload.get("file") or
        payload.get("channel") or payload.get("url") or ""
    )
    dest_ip  = payload.get("ip") or payload.get("remote_ip") or payload.get("destination_ip")
    bytes_tx = int(payload.get("bytes") or payload.get("size") or 0)
    event_type = _SOURCE_EVENT_TYPE[source]

    # Build feature vector from connector-specific signals
    features: dict = payload.get("features", {})
    if source == "vpn":
        features.setdefault("off_hours_login", int(payload.get("off_hours", 0)))
        features.setdefault("vpn_login_count",  1)
    elif source == "gitlab":
        features.setdefault("code_commits",      int(payload.get("commits", 1)))
        features.setdefault("repo_clone_count",  int(payload.get("clones", 0)))
    elif source == "gdrive":
        features.setdefault("file_copy_count",   int(payload.get("copies", 0)))
        features.setdefault("http_upload_bytes", bytes_tx)
    elif source == "slack":
        features.setdefault("message_count",     int(payload.get("messages", 1)))

    event = NormalizedEvent(
        user_id=user_id,
        event_type=event_type,
        action_type=source.upper(),
        resource_accessed=resource[:255] if resource else None,
        destination_ip=dest_ip,
        bytes_transferred=bytes_tx,
    )
    db.add(event)
    db.commit()
    db.refresh(event)

    publish_event({
        "user_id":            user_id,
        "features":           features,
        "context_indicators": payload.get("context_indicators", {}),
        "event_type":         event_type,
        "asset_tier":         payload.get("asset_tier", "TIER3"),
        "sequence":           payload.get("sequence"),
    })

    logger.info(f"Connector [{source}] event id={event.id} user={user_id}")
    return {"status": "accepted", "source": source, "event_id": event.id}


@router.post("/upload", status_code=202)
async def upload_log_file(
    file: UploadFile = File(...),
    source: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """
    POST /ingestion/upload — manual CSV or JSON log file upload.
    Accepts any CSV/JSON, maps to NormalizedEvents, and queues for pipeline processing.
    """
    filename = file.filename or ""
    if not (filename.endswith(".csv") or filename.endswith(".json")):
        raise HTTPException(status_code=400, detail="Only .csv or .json files accepted.")

    contents = await file.read()

    if filename.endswith(".json"):
        import json as _json
        try:
            records = _json.loads(contents.decode("utf-8", errors="replace"))
            if isinstance(records, dict):
                records = [records]
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid JSON: {e}")

        accepted, errors = 0, 0
        for row in records:
            try:
                user_id = str(row.get("user_id") or row.get("user") or "upload_unknown")
                event = NormalizedEvent(
                    user_id=user_id,
                    event_type=row.get("event_type", "upload_event"),
                    action_type=(source or row.get("source", "UPLOAD")).upper()[:50],
                    resource_accessed=str(row.get("resource", ""))[:255] or None,
                    destination_ip=str(row.get("ip", ""))[:45] or None,
                    bytes_transferred=int(row.get("bytes", 0)),
                )
                db.add(event)
                publish_event({
                    "user_id": user_id,
                    "features": row.get("features", {}),
                    "event_type": event.event_type,
                    "asset_tier": row.get("asset_tier", "TIER3"),
                })
                accepted += 1
            except Exception:
                errors += 1
        db.commit()
        return {"status": "imported", "accepted": accepted, "skipped": errors, "format": "json"}

    # CSV path — reuse the CERT import logic
    try:
        text_io = io.StringIO(contents.decode("utf-8", errors="replace"))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Cannot decode file: {e}")

    reader = csv.DictReader(text_io)
    accepted, errors, batch = 0, 0, []
    for raw_row in reader:
        row = {k.lower().strip(): v for k, v in raw_row.items()}
        try:
            user_id    = row.get("user_id") or row.get("user") or "upload_unknown"
            event_type = _ACTIVITY_MAP.get((row.get("activity") or "").lower(), row.get("event_type", "upload_event"))
            event = NormalizedEvent(
                user_id=user_id,
                event_type=event_type,
                action_type=(source or row.get("source", "UPLOAD")).upper()[:50],
                resource_accessed=str(row.get("resource", row.get("filename", "")))[:255] or None,
                destination_ip=str(row.get("ip", ""))[:45] or None,
                bytes_transferred=int(float(row.get("bytes", row.get("size", 0)) or 0)),
            )
            batch.append((event, user_id))
            accepted += 1
            if len(batch) >= 500:
                for ev, _ in batch:
                    db.add(ev)
                db.commit()
                for ev, uid in batch:
                    publish_event({"user_id": uid, "features": {}, "event_type": ev.event_type, "asset_tier": "TIER3"})
                batch.clear()
        except Exception:
            errors += 1

    if batch:
        for ev, _ in batch:
            db.add(ev)
        db.commit()
        for ev, uid in batch:
            publish_event({"user_id": uid, "features": {}, "event_type": ev.event_type, "asset_tier": "TIER3"})

    return {"status": "imported", "accepted": accepted, "skipped": errors, "format": "csv"}


@router.post("/cert-dataset/import", status_code=202)
async def import_cert_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    POST /ingestion/cert-dataset/import
    Bulk-import CERT Insider Threat Dataset v4.2 CSV.
    Streams rows into normalized_events + publishes each to ML pipeline.
    Expected CSV columns (flexible): id, date, user, pc, activity, details, ...
    """
    if not file.filename.endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files accepted.")

    contents = await file.read()
    try:
        text_io = io.StringIO(contents.decode("utf-8", errors="replace"))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Cannot decode file: {e}")

    reader = csv.DictReader(text_io)
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV has no headers.")

    # Normalise header names to lowercase
    fields = [f.lower().strip() for f in reader.fieldnames]

    accepted = 0
    errors   = 0
    batch    = []

    for raw_row in reader:
        row = {k.lower().strip(): v for k, v in raw_row.items()}
        try:
            user_id    = row.get("user") or row.get("user_id") or "cert_unknown"
            activity   = (row.get("activity") or "unknown").lower().strip()
            event_type = _ACTIVITY_MAP.get(activity, activity)
            resource   = row.get("to") or row.get("filename") or row.get("url") or row.get("details", "")
            dest_ip    = row.get("to_ip") or row.get("destination_ip") or row.get("ip")

            # Parse timestamp: CERT v4.2 format is MM/DD/YYYY HH:MM:SS
            ts = None
            for date_col in ("date", "timestamp", "datetime", "time"):
                raw_ts = row.get(date_col, "").strip()
                if raw_ts:
                    for fmt in ("%m/%d/%Y %H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
                        try:
                            ts = datetime.strptime(raw_ts, fmt)
                            break
                        except ValueError:
                            continue
                    if ts:
                        break

            # Build feature dict from row content
            bytes_tx = 0
            try:
                bytes_tx = int(float(row.get("size", 0) or 0))
            except (ValueError, TypeError):
                pass

            features = {
                "file_copy_count":    1 if "copy" in activity or "file" in activity else 0,
                "http_upload_bytes":  bytes_tx if "http" in activity else 0,
                "off_hours_login":    1 if "after" in row.get("details", "").lower() else 0,
                "usb_event_count":    1 if "device" in activity or "usb" in activity else 0,
                "email_recipients":   1 if "email" in activity else 0,
            }

            event = NormalizedEvent(
                user_id=user_id,
                event_type=event_type,
                action_type=activity.upper()[:50],
                resource_accessed=str(resource)[:255] if resource else None,
                destination_ip=str(dest_ip)[:45] if dest_ip else None,
                bytes_transferred=bytes_tx,
            )
            if ts:
                event.timestamp = ts

            batch.append((event, features, user_id))
            accepted += 1

            # Flush every 500 rows to avoid OOM
            if len(batch) >= 500:
                for ev, _, _ in batch:
                    db.add(ev)
                db.commit()
                for ev, feat, uid in batch:
                    publish_event({
                        "user_id":  uid,
                        "features": feat,
                        "event_type": ev.event_type,
                        "asset_tier": "TIER3",
                    })
                batch.clear()

        except Exception as row_err:
            logger.debug(f"CERT import row error: {row_err}")
            errors += 1

    # Flush remaining
    if batch:
        for ev, _, _ in batch:
            db.add(ev)
        db.commit()
        for ev, feat, uid in batch:
            publish_event({
                "user_id":  uid,
                "features": feat,
                "event_type": ev.event_type,
                "asset_tier": "TIER3",
            })

    logger.info(f"CERT dataset import complete: {accepted} accepted, {errors} skipped")
    return {
        "status":   "imported",
        "accepted": accepted,
        "skipped":  errors,
        "message":  f"Queued {accepted} events for ML pipeline processing.",
    }
