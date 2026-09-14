# backend/app/api/v1/ingestion.py
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.services.ingestion_service import normalize_event
from pydantic import BaseModel
from typing import Optional
import json

router = APIRouter(prefix="/ingestion", tags=["ingestion"])

class RawEventPayload(BaseModel):
    user_id:    Optional[str]
    event_type: str
    timestamp:  Optional[str]
    ip_address: Optional[str]
    asset_id:   Optional[str]
    detail:     Optional[dict] = {}

@router.post("/logs/{source}")
async def ingest_log(source: str, payload: RawEventPayload, db: Session = Depends(get_db)):
    """
    Generic webhook endpoint for all connectors.
    Source: vpn | gitlab | gdrive | jira | slack
    """
    allowed_sources = {"vpn", "gitlab", "gdrive", "jira", "slack"}
    if source not in allowed_sources:
        raise HTTPException(400, f"Unknown source: {source}")
    
    raw = payload.dict()
    normalized = normalize_event(raw, source)
    
    # Write to raw_events
    db.execute(
        """INSERT INTO raw_events (source, user_id, event_type, timestamp, payload)
           VALUES (:source, :user_id, :event_type, NOW(), :payload)""",
        {"source": source, "user_id": raw.get("user_id"), 
         "event_type": raw.get("event_type"), "payload": json.dumps(raw)}
    )
    
    # Write to normalized_events
    db.execute(
        """INSERT INTO normalized_events 
           (source, user_id, event_type, timestamp, ip_address, asset_id, detail, risk_hint)
           VALUES (:source, :user_id, :event_type, NOW(), :ip, :asset, :detail, :risk)""",
        {"source": normalized["source"], "user_id": normalized["user_id"],
         "event_type": normalized["event_type"], "ip": normalized["ip_address"],
         "asset": normalized["asset_id"], "detail": json.dumps(raw),
         "risk": normalized["risk_hint"]}
    )
    db.commit()
    
    return {"status": "accepted", "source": source, "risk_hint": normalized["risk_hint"]}

@router.get("/status")
async def ingestion_status():
    return {"status": "healthy", "connectors": ["vpn", "gitlab", "gdrive", "jira", "slack"]}
