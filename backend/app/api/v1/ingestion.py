# backend/app/api/v1/endpoints/ingestion.py
import csv
import io
import json
import logging
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.ingestion_service import normalize_event

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/ingestion", tags=["M1 - Ingestion"])

KNOWN_CERT_TYPES = {"logon", "file", "http", "device", "email"}
ALLOWED_SOURCES  = {"vpn", "gitlab", "gdrive", "jira", "slack"}


# ─── Schemas ──────────────────────────────────────────────────────────────────

class RawEventPayload(BaseModel):
    user_id:    Optional[str] = None
    event_type: str
    timestamp:  Optional[str] = None
    ip_address: Optional[str] = None
    asset_id:   Optional[str] = None
    detail:     Optional[dict] = {}


class UploadResult(BaseModel):
    filename:      str
    detected_type: str
    rows_parsed:   int
    rows_inserted: int
    rows_skipped:  int
    message:       str


# ─── 1. Real-Time Connector Webhook ──────────────────────────────────────────

@router.post("/logs/{source}")
async def ingest_log(source: str, payload: RawEventPayload, db: Session = Depends(get_db)):
    """
    Generic webhook endpoint for all connectors.
    Source: vpn | gitlab | gdrive | jira | slack
    """
    if source not in ALLOWED_SOURCES:
        raise HTTPException(400, f"Unknown source: '{source}'. Allowed: {sorted(ALLOWED_SOURCES)}")

    raw = payload.dict()
    normalized = normalize_event(raw, source)

    # 1. Write to raw_events
    try:
        db.execute(
            text("""
                INSERT INTO raw_events (source, user_id, event_type, timestamp, payload)
                VALUES (:source, :user_id, :event_type, NOW(), :payload)
            """),
            {
                "source": source,
                "user_id": raw.get("user_id"),
                "event_type": raw.get("event_type"),
                "payload": json.dumps(raw),
            },
        )
    except Exception as e:
        logger.warning(f"Could not persist to raw_events: {e}")

    # 2. Write to normalized_events
    db.execute(
        text("""
            INSERT INTO normalized_events 
            (source, user_id, event_type, timestamp, ip_address, asset_id, detail, risk_hint)
            VALUES (:source, :user_id, :event_type, NOW(), :ip, :asset, :detail, :risk)
        """),
        {
            "source": normalized.get("source", source),
            "user_id": normalized.get("user_id", raw.get("user_id")),
            "event_type": normalized.get("event_type", raw.get("event_type")),
            "ip": normalized.get("ip_address"),
            "asset": normalized.get("asset_id"),
            "detail": json.dumps(raw),
            "risk": normalized.get("risk_hint", 0.0),
        },
    )
    db.commit()

    return {"status": "accepted", "source": source, "risk_hint": normalized.get("risk_hint", 0.0)}


# ─── 2. Day 5 Task 3: Multipart CSV Upload ────────────────────────────────────

@router.post("/upload", response_model=UploadResult)
async def upload_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Upload CERT v4.2 CSV → auto-detect type → insert into normalized_events.
    """
    content = await file.read()
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(413, "File exceeds 50 MB limit.")

    try:
        text_content = content.decode("utf-8")
    except UnicodeDecodeError:
        text_content = content.decode("latin-1")

    reader = csv.DictReader(io.StringIO(text_content))
    detected_type = _detect_cert_type(reader.fieldnames or [], file.filename or "")
    if detected_type == "unknown":
        raise HTTPException(422, "Cannot detect CERT log type from columns.")

    parsed, inserted, skipped = 0, 0, 0
    for row in reader:
        parsed += 1
        user_id = row.get("user", row.get("User", row.get("user_id", "unknown")))
        try:
            db.execute(
                text("""
                    INSERT INTO normalized_events 
                    (source, user_id, event_type, timestamp, ip_address, asset_id, detail, risk_hint)
                    VALUES (:source, :user_id, :event_type, NOW(), :ip, :asset, :detail, :risk)
                """),
                {
                    "source": detected_type,
                    "user_id": user_id,
                    "event_type": f"{detected_type}_activity",
                    "ip": row.get("ip", row.get("pc", None)),
                    "asset": row.get("filename", row.get("url", None)),
                    "detail": json.dumps(row),
                    "risk": 0.0,
                },
            )
            inserted += 1
        except Exception as exc:
            logger.warning(f"Skipped row {parsed}: {exc}")
            skipped += 1

    db.commit()
    return UploadResult(
        filename=file.filename or "unknown",
        detected_type=detected_type,
        rows_parsed=parsed,
        rows_inserted=inserted,
        rows_skipped=skipped,
        message=f"Imported {inserted} '{detected_type}' events. {skipped} skipped.",
    )


# ─── 3. Ingestion Health Check ────────────────────────────────────────────────

@router.get("/status")
async def ingestion_status(db: Session = Depends(get_db)):
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    return {
        "status": "healthy" if db_ok else "degraded",
        "db_connected": db_ok,
        "connectors": list(ALLOWED_SOURCES),
    }


# ─── Helper ──────────────────────────────────────────────────────────────────

def _detect_cert_type(fieldnames: list, filename: str) -> str:
    fname = filename.lower()
    for t in KNOWN_CERT_TYPES:
        if t in fname:
            return t
    cols = [c.lower() for c in fieldnames]
    if "to" in cols and ("cc" in cols or "bcc" in cols):
        return "email"
    if "url" in cols:
        return "http"
    if "filename" in cols or "to_removable_media" in cols:
        return "file"
    if "activity" in cols or "logon" in cols:
        return "logon"
    return "unknown"
