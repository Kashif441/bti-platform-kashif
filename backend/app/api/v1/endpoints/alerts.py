from typing import List, Optional
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.alert import Alert, AlertStatus
from app.schemas.alert import AlertDispatchRequest, AlertDispatchResponse, AlertOut
from app.services.alert_dispatcher import AlertDispatcher

router = APIRouter(tags=["Alerts — M6"])


class AcknowledgeRequest(BaseModel):
    acknowledged_by: str
    notes: Optional[str] = None


@router.post("/dispatch", response_model=AlertDispatchResponse, status_code=status.HTTP_200_OK)
def dispatch_alert(payload: AlertDispatchRequest, db: Session = Depends(get_db)):
    dispatcher = AlertDispatcher(db)
    return dispatcher.dispatch(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        incident_id=payload.incident_id,
        email_override=payload.email_recipient,
        slack_override=payload.slack_channel,
    )


@router.get("/", response_model=List[AlertOut])
def list_alerts(
    user_id: Optional[str] = Query(None),
    risk_band: Optional[str] = Query(None),
    limit: int = Query(50, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    q = db.query(Alert)
    if user_id:   q = q.filter(Alert.user_id == user_id)
    if risk_band: q = q.filter(Alert.risk_band == risk_band.upper())
    return q.order_by(Alert.created_at.desc()).offset(offset).limit(limit).all()


@router.get("/{alert_id}", response_model=AlertOut)
def get_alert(alert_id: int, db: Session = Depends(get_db)):
    a = db.query(Alert).filter(Alert.id == alert_id).first()
    if not a:
        raise HTTPException(status_code=404, detail=f"Alert {alert_id} not found")
    return a


@router.post("/{alert_id}/acknowledge", status_code=200)
def acknowledge_alert(
    alert_id: int,
    payload: AcknowledgeRequest,
    db: Session = Depends(get_db),
):
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail=f"Alert {alert_id} not found")
    if alert.status == AlertStatus.sent:
        return {"message": f"Alert {alert_id} already acknowledged.", "alert_id": alert_id}

    alert.status = AlertStatus.sent
    alert.resolved_at = datetime.utcnow()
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
