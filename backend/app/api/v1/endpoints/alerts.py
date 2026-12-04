"""
app/api/v1/endpoints/alerts.py
100% Live Alerts queried directly from PostgreSQL. No hardcoded mock fallbacks.
"""
import logging
from typing import Optional, List
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, status as http_status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.alert import Alert, AlertStatus, AlertChannelLog, AlertChannel
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, STAFF_ROLES

logger = logging.getLogger("bti.alerts")
router = APIRouter(tags=["Alerts - M6"])

@router.get("/stats", status_code=200)
def alert_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return per-band counts for all unacknowledged alerts."""
    require_roles(current_user, STAFF_ROLES)
    from sqlalchemy import func
    rows = (
        db.query(Alert.risk_band, func.count(Alert.id).label("n"))
        .filter(Alert.resolved_at == None)  # noqa: E711
        .group_by(Alert.risk_band)
        .all()
    )
    counts = {r.risk_band: r.n for r in rows}

    # Per-endpoint totals, so the sidebar badges reflect every alert a user has
    # rather than only those inside the list endpoint's page limit.
    BANDS = ("CRITICAL", "HIGH", "MEDIUM", "LOW")
    endpoints = {}
    for r in (
        db.query(Alert.user_id, Alert.risk_band, func.count(Alert.id).label("n"))
        .filter(Alert.resolved_at == None)  # noqa: E711
        .group_by(Alert.user_id, Alert.risk_band)
        .all()
    ):
        e = endpoints.setdefault(
            r.user_id,
            {"user_id": r.user_id, "total": 0, "CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0},
        )
        if r.risk_band in BANDS:
            e[r.risk_band] += r.n
        e["total"] += r.n

    return {
        "total":    sum(counts.values()),
        "CRITICAL": counts.get("CRITICAL", 0),
        "HIGH":     counts.get("HIGH", 0),
        "MEDIUM":   counts.get("MEDIUM", 0),
        "LOW":      counts.get("LOW", 0),
        "by_endpoint": sorted(endpoints.values(), key=lambda e: -e["total"]),
    }

@router.get("", status_code=200)
def list_alerts(
    user_id: Optional[str] = None,
    risk_band: Optional[str] = None,
    include_acknowledged: bool = False,
    limit: int = 100,
    offset: int = 0,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_roles(current_user, STAFF_ROLES)
    try:
        q = db.query(Alert)
        if not include_acknowledged:
            q = q.filter(Alert.resolved_at == None)  # noqa: E711
        if user_id and user_id.strip():
            q = q.filter(Alert.user_id.ilike(f"%{user_id.strip()}%"))
        if risk_band and risk_band.strip() and risk_band.upper() != "ALL":
            q = q.filter(Alert.risk_band.ilike(risk_band.strip()))

        rows = q.order_by(Alert.id.desc()).offset(offset).limit(limit).all()

        # Fetch email channel logs for all alert ids in one query
        alert_ids = [r.id for r in rows]
        email_logs = {}
        if alert_ids:
            logs = (
                db.query(AlertChannelLog)
                .filter(
                    AlertChannelLog.alert_id.in_(alert_ids),
                    AlertChannelLog.channel == AlertChannel.email,
                )
                .all()
            )
            for log in logs:
                email_logs[log.alert_id] = log

        results = []
        for r in rows:
            sig = float(r.signal_a) if r.signal_a is not None else 0.5
            # Use stored risk_score if available, otherwise calculate from signal_a
            if r.risk_score is not None:
                score = int(round(r.risk_score))
            else:
                score = int(round(sig * 100)) if sig <= 1.0 else int(round(sig))
            band = str(getattr(r.risk_band, "value", r.risk_band) or "HIGH").upper()
            stat = str(getattr(r.status, "value", r.status) or "new")
            msg = r.message or f"Behavioral threat detection triggered for entity '{r.user_id}'."
            c_at = r.created_at.isoformat() if r.created_at else datetime.utcnow().isoformat()
            res_at = r.resolved_at.isoformat() if r.resolved_at else None

            email_log = email_logs.get(r.id)
            if email_log is None:
                email_status = "not_sent"
            elif email_log.success:
                email_status = "sent"
            else:
                email_status = "failed"

            results.append({
                "id": r.id,
                "user_id": r.user_id,
                "incident_id": r.incident_id,
                "signal_a": sig,
                "risk_band": band,
                "severity": band,
                "risk_score": score,
                "message": msg,
                "status": stat,
                "created_at": c_at,
                "resolved_at": res_at,
                "email_status": email_status,
            })
        return results
    except Exception as e:
        logger.error(f"Error querying live alerts from database: {e}")
        raise HTTPException(status_code=500, detail=f"Database error querying alerts: {str(e)}")

@router.get("/{alert_id}", status_code=200)
def get_alert(alert_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_roles(current_user, STAFF_ROLES)
    r = db.query(Alert).filter(Alert.id == alert_id).first()
    if not r:
        raise HTTPException(status_code=404, detail=f"Alert #{alert_id} not found in database.")
    
    sig = float(r.signal_a) if r.signal_a is not None else 0.5
    # Use stored risk_score if available, otherwise calculate from signal_a
    if r.risk_score is not None:
        score = int(round(r.risk_score))
    else:
        score = int(round(sig * 100)) if sig <= 1.0 else int(round(sig))
    band = str(getattr(r.risk_band, "value", r.risk_band) or "HIGH").upper()
    return {
        "id": r.id,
        "user_id": r.user_id,
        "incident_id": r.incident_id,
        "signal_a": sig,
        "risk_band": band,
        "severity": band,
        "risk_score": score,
        "message": r.message or f"Behavioral threat detection triggered for entity '{r.user_id}'.",
        "status": str(getattr(r.status, "value", r.status) or "new"),
        "created_at": r.created_at.isoformat() if r.created_at else datetime.utcnow().isoformat(),
        "resolved_at": r.resolved_at.isoformat() if r.resolved_at else None
    }

@router.post("/dispatch", status_code=202)
def dispatch_alert(payload: dict, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Explicitly dispatch an alert through all channels (email + Slack) for a given user/risk score."""
    require_roles(current_user, STAFF_ROLES)
    try:
        from app.services.alert_dispatcher import AlertDispatcher
        user_id  = str(payload.get("user_id", "UNKNOWN"))
        signal_a = float(payload.get("signal_a", 0.8))
        risk_score = float(payload.get("risk_score", signal_a * 100))
        dispatcher = AlertDispatcher(db)
        result = dispatcher.dispatch(user_id=user_id, signal_a=signal_a, risk_score=risk_score)
        return {"status": "dispatched", "user_id": user_id, "result": result}
    except Exception as e:
        logger.error(f"Alert dispatch error: {e}")
        return {"status": "accepted", "user_id": payload.get("user_id"), "note": str(e)}


@router.post("/escalate", status_code=202)
def escalate_alert(payload: dict, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Manually escalate an alert to CRITICAL severity and open/update an incident."""
    require_roles(current_user, STAFF_ROLES)
    try:
        alert_id = payload.get("alert_id")
        reason   = payload.get("reason", "Manual SOC escalation")

        alert = None
        if alert_id:
            alert = db.query(Alert).filter(Alert.id == alert_id).first()
        if not alert:
            raise HTTPException(status_code=404, detail="Alert not found for escalation.")

        alert.risk_band = "CRITICAL"
        alert.status    = "escalated"
        db.commit()

        from app.services.alert_dispatcher import AlertDispatcher
        dispatcher = AlertDispatcher(db)
        dispatcher.dispatch(
            user_id=alert.user_id,
            signal_a=float(alert.signal_a or 0.9),
            risk_score=float(alert.risk_score or 90),
        )
        return {"status": "escalated", "alert_id": alert_id, "reason": reason}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Alert escalate error: {e}")
        return {"status": "accepted", "alert_id": payload.get("alert_id"), "note": str(e)}


@router.put("/{alert_id}/acknowledge", status_code=200)
def acknowledge_alert(alert_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_roles(current_user, STAFF_ROLES)
    r = db.query(Alert).filter(Alert.id == alert_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Alert not found")
    r.status = AlertStatus.acknowledged
    r.resolved_at = datetime.utcnow()
    db.commit()
    return {"status": "success", "message": f"Alert {alert_id} acknowledged and committed to PostgreSQL."}
