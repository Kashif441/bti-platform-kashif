from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from typing import Optional, List
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.alert import Alert, AlertStatus

router = APIRouter()


class AcknowledgeRequest(BaseModel):
    acknowledged_by: str
    notes: Optional[str] = None


@router.post("/{alert_id}/acknowledge", status_code=200)
def acknowledge_alert(
    alert_id: int,
    payload: AcknowledgeRequest,
    db: Session = Depends(get_db),
):
    """
    POST /api/v1/alerts/{alert_id}/acknowledge

    SOC analyst acknowledges an alert, stopping escalation timer.
    Sets status to 'sent' + records who acknowledged it.
    """
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(404, f"Alert {alert_id} not found")
    if alert.status == AlertStatus.sent:
        return {"message": f"Alert {alert_id} already acknowledged.", "alert_id": alert_id}

    alert.status = AlertStatus.sent
    alert.resolved_at = datetime.utcnow()
    # Store acknowledgement in message field
    alert.message = (
        f"{alert.message or ''} | ACK by {payload.acknowledged_by}"
        f"{' — ' + payload.notes if payload.notes else ''}"
    )
    db.commit()
    db.refresh(alert)
    return {
        "alert_id": alert.id,
        "status": alert.status,
        "acknowledged_by": payload.acknowledged_by,
        "resolved_at": alert.resolved_at,
    }
