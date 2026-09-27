"""
M6 - Smart Alert Hub endpoints.

RBAC note: the shared JWT dependency (app/core/security.py) is not implemented yet, so these
routes are currently open. Once get_current_user() exists, add
`Depends(require_role("manager", "admin"))` to acknowledge, and an internal-only guard to
/dispatch and /escalate.
"""
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.alert import Alert
from app.models.risk import RiskScore
from app.models.user import User
from app.schemas.alert_schema import (
    AlertAcknowledgeRequest,
    AlertDetailResponse,
    AlertDispatchRequest,
    AlertDispatchResponse,
    AlertEscalateResponse,
    AlertListResponse,
    AlertResponse,
)
from app.services import alert_dispatcher, audit_service

router = APIRouter()


def _summary(db: Session, alert: Alert) -> dict:
    user_name = None
    if alert.user_id.isdigit():
        user = db.get(User, int(alert.user_id))
        user_name = user.full_name if user else None
    data = AlertResponse.model_validate(alert).model_dump()
    data["user_name"] = user_name
    data["status"] = alert_dispatcher.alert_status(alert)
    return data


@router.post("/dispatch", response_model=AlertDispatchResponse)
def dispatch(payload: AlertDispatchRequest, db: Session = Depends(get_db)):
    """Internal call from the pipeline worker right after /risk/compute (and /explain/generate)."""
    try:
        result = alert_dispatcher.dispatch_alert(
            db,
            risk_score_id=payload.risk_score_id,
            user_id=payload.user_id,
            raw_score_r=payload.raw_score_r,
            probability_p=payload.probability_p,
            explanation=payload.explanation,
            shap_values=payload.shap_values,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return AlertDispatchResponse(
        alert_id=result.alert.id if result.alert else None,
        channels_notified=result.channels,
        escalation_scheduled_at=result.escalation_scheduled_at,
        detail=result.detail or None,
    )


@router.get("", response_model=AlertListResponse)
def list_alerts(
    status: Optional[str] = Query(None, pattern="^(unacknowledged|acknowledged|escalated)$",
                                  description="unacknowledged = not yet acknowledged (includes escalated)"),
    department: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    q = db.query(Alert)
    if status == "acknowledged":
        q = q.filter(Alert.acknowledged_at.isnot(None))
    elif status == "unacknowledged":
        q = q.filter(Alert.acknowledged_at.is_(None))
    elif status == "escalated":
        q = q.filter(Alert.acknowledged_at.is_(None), Alert.slack_sent_at.isnot(None))
    if department:
        q = q.filter(Alert.department == department)
    total = q.count()
    rows = q.order_by(Alert.sent_at.desc(), Alert.id.desc()).offset(offset).limit(limit).all()
    return AlertListResponse(items=[_summary(db, a) for a in rows], total=total)


@router.post("/escalate", response_model=AlertEscalateResponse)
def escalate(db: Session = Depends(get_db)):
    """Internal: fire Slack for alerts past the 10-minute SLA with no acknowledgment."""
    escalated: List[Alert] = alert_dispatcher.escalate_overdue_alerts(db)
    return AlertEscalateResponse(count=len(escalated), escalated=[a.id for a in escalated])


@router.get("/{alert_id}", response_model=AlertDetailResponse)
def get_alert(alert_id: int, db: Session = Depends(get_db)):
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail=f"Alert {alert_id} not found")

    data = _summary(db, alert)
    risk = db.get(RiskScore, alert.risk_score_id)
    data["risk_score_detail"] = (
        {
            "id": risk.id, "signal_a": risk.signal_a, "signal_b": risk.signal_b, "signal_c": risk.signal_c,
            "signal_d": risk.signal_d, "raw_score_r": risk.raw_score_r, "risk_band": risk.risk_band,
            "context_snapshot": risk.context_snapshot,
            "computed_at": risk.computed_at.isoformat() if risk.computed_at else None,
        }
        if risk else None
    )
    data["channel_logs"] = alert.channel_logs

    audit_rows, _ = audit_service.query_audit(db, entity_type="alert", entity_id=alert.id, page_size=100)
    data["timeline"] = [
        {"at": r.created_at.isoformat(), "actor": r.actor, "action": r.action, "detail": r.detail}
        for r in reversed(audit_rows)
    ]
    return data


@router.post("/{alert_id}/acknowledge", response_model=AlertResponse)
def acknowledge(alert_id: int, payload: AlertAcknowledgeRequest, db: Session = Depends(get_db)):
    """Manager/admin acknowledges the alert, cancelling any pending Slack escalation."""
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status_code=404, detail=f"Alert {alert_id} not found")
    if alert.acknowledged_at is not None:
        raise HTTPException(status_code=409, detail="Alert already acknowledged")
    try:
        alert = alert_dispatcher.acknowledge_alert(db, alert, payload.acknowledged_by, payload.note)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    return _summary(db, alert)
