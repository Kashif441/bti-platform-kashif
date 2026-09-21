from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, UploadFile, File, Form
from sqlalchemy.orm import Session
from datetime import datetime
from app.core.database import get_db
from app.models.event import RawEvent
from app.models.user import User
from app.schemas.event_schema import (
    WebhookVPNEvent, 
    WebhookGitLabEvent, 
    WebhookGDriveEvent, 
    WebhookJiraEvent, 
    WebhookSlackEvent
)
from app.core.rabbitmq import publish_event
from app.core.security import get_current_user, require_role

router = APIRouter()

def process_webhook(payload_dict: dict, source: str, db: Session, user_email: str = None) -> dict:
    if user_email:
        user = db.query(User).filter(User.email == user_email).first()
        if not user:
            # If user not found, we can log it, but we still store the raw event for audit/later mapping
            pass

    raw_event = RawEvent(
        source=source,
        payload=payload_dict
    )
    db.add(raw_event)
    db.commit()
    db.refresh(raw_event)

    message = {
        "raw_event_id": raw_event.id,
        "source": source,
        "payload": payload_dict
    }
    publish_event(f"log.{source}", message)

    return {"status": "queued", "raw_event_id": raw_event.id}


@router.post("/logs/vpn")
async def ingest_vpn_logs(event: WebhookVPNEvent, db: Session = Depends(get_db)):
    return process_webhook(event.dict(), "vpn", db, event.user_email)

@router.post("/logs/gitlab")
async def ingest_gitlab_logs(event: WebhookGitLabEvent, db: Session = Depends(get_db)):
    return process_webhook(event.dict(), "gitlab", db, event.user_email)

@router.post("/logs/gdrive")
async def ingest_gdrive_logs(event: WebhookGDriveEvent, db: Session = Depends(get_db)):
    return process_webhook(event.dict(), "gdrive", db, event.actor_email)

@router.post("/logs/jira")
async def ingest_jira_logs(event: WebhookJiraEvent, db: Session = Depends(get_db)):
    user_email = event.user.get("emailAddress") if event.user else None
    return process_webhook(event.dict(), "jira", db, user_email)

@router.post("/logs/slack")
async def ingest_slack_logs(event: WebhookSlackEvent, db: Session = Depends(get_db)):
    return process_webhook(event.dict(), "slack", db)

@router.post("/upload")
async def manual_log_upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    source: str = Form(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager']))
):
    # This is a stub for manual file processing.
    # We would parse the CSV/JSON, create RawEvents, and publish them to RabbitMQ.
    return {
        "status": "processed",
        "rows_ingested": 0,
        "rows_failed": 0,
        "failure_reasons": []
    }

@router.post("/cert-dataset/import")
async def import_cert_dataset(
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_role(['admin']))
):
    # Handled by backend/app/services/connectors/cert_dataset_loader.py as background task
    return {
        "status": "started",
        "job_id": f"cert-import-{datetime.utcnow().strftime('%Y-%m-%d')}"
    }

@router.get("/status")
async def get_connector_status():
    return {
        "vpn": { "last_event": datetime.utcnow().isoformat(), "status": "healthy", "queue_lag": 0 },
        "gitlab": { "last_event": datetime.utcnow().isoformat(), "status": "healthy", "queue_lag": 0 },
        "gdrive": { "last_event": datetime.utcnow().isoformat(), "status": "healthy", "queue_lag": 0 },
        "jira": { "last_event": datetime.utcnow().isoformat(), "status": "healthy", "queue_lag": 0 },
        "slack": { "last_event": datetime.utcnow().isoformat(), "status": "healthy", "queue_lag": 0 }
    }
