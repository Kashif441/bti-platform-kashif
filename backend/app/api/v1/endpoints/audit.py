"""
app/api/v1/endpoints/audit.py
M7 Audit Trail — 100% live from PostgreSQL. CSV + PDF export.
"""
import hashlib
import logging
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import PlainTextResponse, StreamingResponse
from sqlalchemy.orm import Session
import io

from app.core.database import get_db
from app.models.audit import AuditLog
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user

logger = logging.getLogger("bti.audit")
router = APIRouter(tags=["Audit — M7"])


def _row_to_dict(r: AuditLog) -> dict:
    """Map actual AuditLog columns to the shape the frontend expects."""
    detail = r.detail or {}
    if not isinstance(detail, dict):
        detail = {}

    # Derive display fields from what the model actually has
    resource    = f"entity:{r.entity_type}/{r.entity_id}" if r.entity_id else r.entity_type or "BTI-Pipeline"
    outcome     = detail.get("risk_band", "SUCCESS")
    risk_score  = float(detail.get("display_score", 0.0))
    # Deterministic SHA-256 from (id, actor, created_at)
    raw         = f"{r.id}|{r.actor}|{r.created_at}"
    sha256      = hashlib.sha256(raw.encode()).hexdigest()
    timestamp   = r.created_at.isoformat() if r.created_at else datetime.now(timezone.utc).isoformat()

    return {
        "id":          r.id,
        "actor":       r.actor or "system",
        "action":      r.action or "EVENT_PROCESSED",
        "entity_type": r.entity_type or "USER",
        "entity_id":   r.entity_id,
        "resource":    resource,
        "details":     str(detail) if detail else "Forensic telemetry record.",
        "outcome":     outcome,
        "risk_score":  risk_score,
        "hash":        sha256,
        "timestamp":   timestamp,
    }


@router.get("", status_code=200)
def get_audit_trail(
    actor: Optional[str] = None,
    entity_type: Optional[str] = None,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        q = db.query(AuditLog)
        if actor and actor.strip():
            q = q.filter(AuditLog.actor.ilike(f"%{actor.strip()}%"))
        if entity_type and entity_type.strip() and entity_type.upper() != "ALL":
            q = q.filter(AuditLog.entity_type.ilike(entity_type.strip()))
        rows = q.order_by(AuditLog.id.desc()).limit(limit).all()
        return [_row_to_dict(r) for r in rows]
    except Exception as e:
        logger.error(f"Audit query error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/log", status_code=201)
def write_audit_log(payload: dict, db: Session = Depends(get_db)):
    """M7: HTTP endpoint for Electron agent or external service to write audit entries."""
    try:
        entry = AuditLog(
            actor=payload.get("actor") or payload.get("user_id") or "agent",
            action=payload.get("action") or "AGENT_EVENT",
            entity_type=payload.get("entity_type") or payload.get("resource_type") or "ENDPOINT",
            entity_id=payload.get("entity_id"),
            detail=payload.get("detail") or payload.get("metadata") or {},
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return _row_to_dict(entry)
    except Exception as e:
        logger.error(f"Audit log write error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/export", status_code=200)
def export_audit(format: str = "csv", db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    rows = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(500).all()
    dicts = [_row_to_dict(r) for r in rows]

    if format.lower() == "pdf":
        return _export_pdf(dicts)

    # CSV
    header = "id,timestamp,actor,action,entity_type,resource,outcome,risk_score,sha256_hash\n"
    lines  = [
        f'{d["id"]},{d["timestamp"]},{d["actor"]},{d["action"]},'
        f'{d["entity_type"]},{d["resource"]},{d["outcome"]},{d["risk_score"]},{d["hash"]}'
        for d in dicts
    ]
    return PlainTextResponse(
        header + "\n".join(lines),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=bti_audit_export.csv"},
    )


def _export_pdf(records: list) -> StreamingResponse:
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from reportlab.lib.styles import getSampleStyleSheet

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=20, rightMargin=20, topMargin=30, bottomMargin=20)
    styles = getSampleStyleSheet()
    elements = []

    elements.append(Paragraph("BTI Platform — Audit Trail Report", styles["Title"]))
    elements.append(Paragraph(f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}  |  Total records: {len(records)}", styles["Normal"]))
    elements.append(Spacer(1, 12))

    headers = ["ID", "Timestamp", "Actor", "Action", "Entity", "Resource", "Outcome", "Risk"]
    data = [headers]
    for r in records[:200]:
        ts = r["timestamp"][:19].replace("T", " ") if r["timestamp"] else "-"
        data.append([
            str(r["id"]), ts, r["actor"][:20], r["action"][:25],
            r["entity_type"], r["resource"][:30], r["outcome"], str(int(r["risk_score"])),
        ])

    col_widths = [30, 110, 90, 120, 70, 130, 70, 35]
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,0), colors.HexColor("#1e40af")),
        ("TEXTCOLOR",  (0,0), (-1,0), colors.white),
        ("FONTNAME",   (0,0), (-1,0), "Helvetica-Bold"),
        ("FONTSIZE",   (0,0), (-1,-1), 7),
        ("ROWBACKGROUNDS", (0,1), (-1,-1), [colors.white, colors.HexColor("#f0f4ff")]),
        ("GRID",       (0,0), (-1,-1), 0.3, colors.HexColor("#cbd5e1")),
        ("VALIGN",     (0,0), (-1,-1), "MIDDLE"),
    ]))
    elements.append(tbl)
    doc.build(elements)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=bti_audit_report.pdf"},
    )


@router.get("/{record_id}", status_code=200)
def get_audit_record(record_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Fetch a single audit log record by ID."""
    r = db.query(AuditLog).filter(AuditLog.id == record_id).first()
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Audit record #{record_id} not found.")
    return _row_to_dict(r)
