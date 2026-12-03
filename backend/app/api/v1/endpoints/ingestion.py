"""
app/api/v1/endpoints/ingestion.py
M1 Ingestion Pipeline - event submission, connector webhooks, CERT v4.2 bulk import.
"""
import csv
import io
import logging
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Header, status
from pydantic import BaseModel
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rabbitmq import publish_event, commit_with_outbox
from app.models.event import NormalizedEvent
from app.models.outbox import RawEventsOutbox
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.api.v1.endpoints.usb import notify_usb_event
from app.services.access import require_roles, agent_identity, user_identities, MANAGER_ROLES, STAFF_ROLES

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Ingestion - M1"])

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


def _require_manager(current_user: User = Depends(get_current_user)) -> User:
    require_roles(current_user, MANAGER_ROLES)
    return current_user


def _queue_state(queue_name: str = "raw_events") -> dict:
    """Live RabbitMQ state: messages waiting and consumers attached to the pipeline queue."""
    import os
    import pika
    try:
        params = pika.ConnectionParameters(
            host=os.getenv("RABBITMQ_HOST", "localhost"), port=int(os.getenv("RABBITMQ_PORT", "5672")),
            credentials=pika.PlainCredentials(os.getenv("RABBITMQ_USER", "guest"), os.getenv("RABBITMQ_PASS", "guest")),
            connection_attempts=1, socket_timeout=3)
        conn = pika.BlockingConnection(params)
        try:
            q = conn.channel().queue_declare(queue=queue_name, durable=True, passive=True).method
            return {"pipeline": "running" if q.consumer_count else "stopped",
                    "queue_depth": q.message_count, "consumers": q.consumer_count}
        finally:
            conn.close()
    except Exception as e:
        logger.warning("Queue status check failed: %s", e)
        return {"pipeline": "unreachable", "queue_depth": None, "consumers": 0}


def _parse_ts(value) -> Optional[datetime]:
    if not value:
        return None
    for fmt in (None, "%m/%d/%Y %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.fromisoformat(str(value).replace("Z", "+00:00")) if fmt is None else datetime.strptime(str(value), fmt)
        except ValueError:
            continue
    return None


@router.get("/status", status_code=200)
def get_ingestion_status(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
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

    queue = _queue_state()
    return {
        "status": "healthy" if queue["pipeline"] == "running" else "degraded",
        "connectors": connector_statuses,
        "events_processed_today": int(today_count),
        "total_events": int(total),
        **queue,
    }


@router.post("/events", status_code=202)
async def ingest_event(
    payload: dict,
    db: Session = Depends(get_db),
    authorization: str = Header(default=None),
    x_agent_token: str = Header(default=None),
):
    """Accept a raw event, persist + publish to ML pipeline queue."""
    # Validate agent token if provided (Bearer or X-Agent-Token header)
    token_str = x_agent_token
    if not token_str and authorization and authorization.startswith("Bearer "):
        token_str = authorization.split(" ", 1)[1]

    # Raises 401 if token is missing or invalid; owner is always the token's registered user
    user_id = agent_identity(db, token_str)

    # Merge detail + metadata + scan_result into the detail JSONB column for later querying
    detail_data = {}
    if payload.get("detail"):
        detail_data.update(payload["detail"])
    if payload.get("metadata"):
        detail_data.update(payload["metadata"])
    if payload.get("device_name"):
        detail_data["device_name"] = payload["device_name"]
    if payload.get("scan_result"):
        detail_data["scan_result"] = payload["scan_result"]

    # For email events, persist key features into detail so the UI can query them
    features = payload.get("features", {})
    if payload.get("event_type") == "email_activity":
        detail_data["emails_sent"]        = features.get("emails_sent", 0)
        detail_data["emails_after_hours"] = features.get("emails_after_hours", 0)
        detail_data["avg_attachments"]    = features.get("avg_attachments", 0.0)

    _source    = "agent"
    _event_id  = str(payload.get("event_id") or uuid.uuid4())

    event = NormalizedEvent(
        source=_source,
        event_id=_event_id,
        user_id=user_id,
        event_type=payload.get("event_type", "unknown"),
        action_type=payload.get("action_type") or payload.get("action"),
        resource_accessed=payload.get("resource") or payload.get("resource_accessed"),
        destination_ip=payload.get("ip_address"),
        bytes_transferred=int(payload.get("bytes_transferred", 0)),
        detail=detail_data if detail_data else None,
    )
    db.add(event)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.query(NormalizedEvent).filter_by(
            source=_source, user_id=user_id, event_id=_event_id
        ).first()
        logger.info(f"Duplicate event_id={_event_id} user={user_id}; returning existing id={existing.id if existing else None}")
        return {"status": "accepted", "event_id": existing.id if existing else None}

    _amqp_payload = {
        "user_id":            user_id,
        "event_id":           _event_id,
        "features":           payload.get("features", {}),
        "context_indicators": payload.get("context_indicators", {}),
        "event_type":         payload.get("event_type", "unknown"),
        "asset_tier":         payload.get("asset_tier", "TIER2"),
        "sequence":           payload.get("sequence"),
    }
    commit_with_outbox(db, _amqp_payload, _source, user_id, _event_id, event.id)
    db.refresh(event)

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
def ingest_connector_log(source: str, payload: dict, db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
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

    # Extract common fields - connectors may use different field names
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

    _event_id = str(payload.get("event_id") or uuid.uuid4())

    event = NormalizedEvent(
        source=source,
        event_id=_event_id,
        user_id=user_id,
        event_type=event_type,
        action_type=source.upper(),
        resource_accessed=resource[:255] if resource else None,
        destination_ip=dest_ip,
        bytes_transferred=bytes_tx,
    )
    db.add(event)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing = db.query(NormalizedEvent).filter_by(
            source=source, user_id=user_id, event_id=_event_id
        ).first()
        return {"status": "accepted", "source": source, "event_id": existing.id if existing else None}

    _amqp_payload = {
        "user_id":            user_id,
        "event_id":           _event_id,
        "features":           features,
        "context_indicators": payload.get("context_indicators", {}),
        "event_type":         event_type,
        "asset_tier":         payload.get("asset_tier", "TIER3"),
        "sequence":           payload.get("sequence"),
    }
    commit_with_outbox(db, _amqp_payload, source, user_id, _event_id, event.id)
    db.refresh(event)

    logger.info(f"Connector [{source}] event id={event.id} user={user_id}")
    return {"status": "accepted", "source": source, "event_id": event.id}


@router.post("/upload", status_code=202)
async def upload_log_file(
    file: UploadFile = File(...),
    source: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_manager),
):
    """
    POST /ingestion/upload - manual CSV or JSON log file upload.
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
        pending_json: list = []  # (event, amqp_payload, user_id, event_id)
        for row in records:
            try:
                user_id   = str(row.get("user_id") or row.get("user") or "upload_unknown")
                _event_id = str(row.get("event_id") or uuid.uuid4())
                event = NormalizedEvent(
                    source="upload",
                    event_id=_event_id,
                    user_id=user_id,
                    timestamp=_parse_ts(row.get("timestamp") or row.get("date")) or datetime.utcnow(),
                    event_type=row.get("event_type", "upload_event"),
                    action_type=(source or row.get("source", "UPLOAD")).upper()[:50],
                    resource_accessed=str(row.get("resource", ""))[:255] or None,
                    destination_ip=str(row.get("ip", ""))[:45] or None,
                    bytes_transferred=int(row.get("bytes", 0)),
                )
                db.add(event)
                pending_json.append((event, {
                    "user_id":    user_id,
                    "event_id":   _event_id,
                    "features":   row.get("features", {}),
                    "event_type": event.event_type,
                    "asset_tier": row.get("asset_tier", "TIER3"),
                }, user_id, _event_id))
                accepted += 1
            except Exception:
                errors += 1

        # Flush all events to get DB-assigned IDs, then commit events + outbox atomically.
        outbox_json: list = []
        if pending_json:
            db.flush()
            for ev, amqp_payload, uid, eid in pending_json:
                ob = RawEventsOutbox(
                    normalized_event_id=ev.id,
                    source="upload",
                    user_id=uid,
                    event_id=eid,
                    payload=amqp_payload,
                    state="pending",
                )
                db.add(ob)
                outbox_json.append(ob)
        db.commit()

        # Best-effort immediate publish; scheduler retries any pending rows.
        for ob in outbox_json:
            if publish_event(ob.payload):
                ob.state = "published"
            else:
                ob.attempt_count = 1
                ob.last_attempt_at = datetime.utcnow()
        try:
            db.commit()
        except Exception:
            pass

        return {"status": "imported", "accepted": accepted, "skipped": errors, "format": "json"}

    # CSV path - reuse the CERT import logic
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
            _event_id  = str(row.get("event_id") or uuid.uuid4())
            event = NormalizedEvent(
                source="upload",
                event_id=_event_id,
                user_id=user_id,
                timestamp=_parse_ts(row.get("timestamp") or row.get("date")) or datetime.utcnow(),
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
                db.flush()
                _ob_batch = []
                for ev, uid in batch:
                    _amqp = {"user_id": uid, "event_id": ev.event_id, "features": {}, "event_type": ev.event_type, "asset_tier": "TIER3"}
                    _ob = RawEventsOutbox(normalized_event_id=ev.id, source="upload", user_id=uid, event_id=ev.event_id, payload=_amqp, state="pending")
                    db.add(_ob)
                    _ob_batch.append(_ob)
                db.commit()
                for _ob in _ob_batch:
                    if publish_event(_ob.payload):
                        _ob.state = "published"
                    else:
                        _ob.attempt_count = 1
                        _ob.last_attempt_at = datetime.utcnow()
                try:
                    db.commit()
                except Exception:
                    pass
                batch.clear()
        except Exception:
            errors += 1

    if batch:
        for ev, _ in batch:
            db.add(ev)
        db.flush()
        _ob_final_csv = []
        for ev, uid in batch:
            _amqp = {"user_id": uid, "event_id": ev.event_id, "features": {}, "event_type": ev.event_type, "asset_tier": "TIER3"}
            _ob = RawEventsOutbox(normalized_event_id=ev.id, source="upload", user_id=uid, event_id=ev.event_id, payload=_amqp, state="pending")
            db.add(_ob)
            _ob_final_csv.append(_ob)
        db.commit()
        for _ob in _ob_final_csv:
            if publish_event(_ob.payload):
                _ob.state = "published"
            else:
                _ob.attempt_count = 1
                _ob.last_attempt_at = datetime.utcnow()
        try:
            db.commit()
        except Exception:
            pass

    return {"status": "imported", "accepted": accepted, "skipped": errors, "format": "csv"}


@router.post("/cert-dataset/import", status_code=202)
async def import_cert_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_manager),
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

            # Use the row's id column as a stable event_id when available.
            _event_id = str(row.get("id") or uuid.uuid4())
            event = NormalizedEvent(
                source="cert",
                event_id=_event_id,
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
                db.flush()
                _ob_cert_batch = []
                for ev, feat, uid in batch:
                    _amqp = {"user_id": uid, "event_id": ev.event_id, "features": feat, "event_type": ev.event_type, "asset_tier": "TIER3"}
                    _ob = RawEventsOutbox(normalized_event_id=ev.id, source="cert", user_id=uid, event_id=ev.event_id, payload=_amqp, state="pending")
                    db.add(_ob)
                    _ob_cert_batch.append(_ob)
                db.commit()
                for _ob in _ob_cert_batch:
                    if publish_event(_ob.payload):
                        _ob.state = "published"
                    else:
                        _ob.attempt_count = 1
                        _ob.last_attempt_at = datetime.utcnow()
                try:
                    db.commit()
                except Exception:
                    pass
                batch.clear()

        except Exception as row_err:
            logger.debug(f"CERT import row error: {row_err}")
            errors += 1

    # Flush remaining
    if batch:
        for ev, _, _ in batch:
            db.add(ev)
        db.flush()
        _ob_cert_final = []
        for ev, feat, uid in batch:
            _amqp = {"user_id": uid, "event_id": ev.event_id, "features": feat, "event_type": ev.event_type, "asset_tier": "TIER3"}
            _ob = RawEventsOutbox(normalized_event_id=ev.id, source="cert", user_id=uid, event_id=ev.event_id, payload=_amqp, state="pending")
            db.add(_ob)
            _ob_cert_final.append(_ob)
        db.commit()
        for _ob in _ob_cert_final:
            if publish_event(_ob.payload):
                _ob.state = "published"
            else:
                _ob.attempt_count = 1
                _ob.last_attempt_at = datetime.utcnow()
        try:
            db.commit()
        except Exception:
            pass

    logger.info(f"CERT dataset import complete: {accepted} accepted, {errors} skipped")
    return {
        "status":   "imported",
        "accepted": accepted,
        "skipped":  errors,
        "message":  f"Queued {accepted} events for ML pipeline processing.",
    }


@router.get("/file-scans", status_code=200)
def get_file_scans(
    user_id: Optional[str] = None,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    GET /ingestion/file-scans
    Returns file scan events from normalized_events where event_type indicates
    a file was scanned (malware_detected, disguised_file_detected, file_access).
    Query param ?user_id= to filter by user.
    """
    FILE_TYPES = ("malware_detected", "disguised_file_detected", "file_access")

    q = (
        db.query(NormalizedEvent)
        .filter(NormalizedEvent.event_type.in_(FILE_TYPES))
    )
    if current_user.role.value not in STAFF_ROLES:
        q = q.filter(NormalizedEvent.user_id.in_(user_identities(current_user)))
    elif user_id:
        q = q.filter(NormalizedEvent.user_id == user_id)

    events = q.order_by(NormalizedEvent.timestamp.desc()).limit(min(limit, 500)).all()

    results = []
    for ev in events:
        detail = ev.detail or {}
        scan   = detail.get("scan_result") or {}
        # Only include events that have scan data
        if not scan and ev.event_type == "file_access":
            continue
        results.append({
            "id":            ev.id,
            "user_id":       ev.user_id,
            "event_type":    ev.event_type,
            "filename":      ev.resource_accessed or scan.get("filename") or "unknown",
            "timestamp":     ev.timestamp.isoformat() if ev.timestamp else None,
            # scan result fields - fallback to detail summary if no full scan_result
            "final_risk_tier":  scan.get("final_risk_tier")  or detail.get("risk_tier") or "UNKNOWN",
            "final_risk_score": scan.get("final_risk_score"),
            "is_malicious":     scan.get("is_malicious", ev.event_type == "malware_detected"),
            "is_disguised":     scan.get("is_disguised", ev.event_type == "disguised_file_detected"),
            "extension":        scan.get("extension"),
            "real_extension":   scan.get("real_extension") or detail.get("real_extension"),
            "vt_checked":       scan.get("vt_checked", False),
            "vt_malicious":     scan.get("vt_malicious", 0),
            "vt_suspicious":    scan.get("vt_suspicious", 0),
            "vt_engines_total": scan.get("vt_engines_total", 0),
            "vt_threat_name":   scan.get("vt_threat_name") or detail.get("vt_threat_name"),
            "sha256":           scan.get("sha256"),
            "admin_note":       detail.get("admin_note"),
            "admin_note_at":    detail.get("admin_note_at"),
        })

    return results


class NotePayload(BaseModel):
    note: str


@router.patch("/file-scans/{event_id}/note", status_code=200)
def set_scan_note(
    event_id: int,
    body: NotePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    PATCH /ingestion/file-scans/{event_id}/note
    Admin/IT head writes a note on a file scan event. Stored in detail JSONB.
    The note is visible to the user who owns the scan.
    """
    require_roles(current_user, ("admin", "it_head"))
    event = db.query(NormalizedEvent).filter(NormalizedEvent.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="Scan event not found")

    detail = dict(event.detail or {})
    detail["admin_note"]       = body.note.strip()
    detail["admin_note_at"]    = datetime.utcnow().isoformat()
    detail["admin_note_by"]    = current_user.email

    # Use SQLAlchemy's JSONB update
    from sqlalchemy import update
    db.execute(
        update(NormalizedEvent)
        .where(NormalizedEvent.id == event_id)
        .values(detail=detail)
    )
    db.commit()
    logger.info(f"[SCAN NOTE] event_id={event_id} note saved")
    return {"status": "saved", "event_id": event_id}
