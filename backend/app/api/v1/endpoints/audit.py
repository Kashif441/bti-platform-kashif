"""
app/api/v1/endpoints/audit.py
M7 Audit Trail — tamper-evident chain, human/system categorisation, before/after state.
"""
import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import PlainTextResponse, StreamingResponse
from sqlalchemy.orm import Session
import io

from app.core.database import get_db
from app.models.audit import AuditLog
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.audit_service import write_audit, _compute_hash

logger = logging.getLogger("bti.audit")
router = APIRouter(tags=["Audit — M7"])


def _row_to_dict(r: AuditLog) -> dict:
    detail = r.detail or {}
    if not isinstance(detail, dict):
        detail = {}

    resource   = f"{r.entity_type}/{r.entity_id}" if r.entity_id else (r.entity_type or "BTI-System")
    outcome    = detail.get("risk_band", "SUCCESS")
    risk_score = float(detail.get("display_score", 0.0))
    timestamp  = r.created_at.isoformat() if r.created_at else datetime.now(timezone.utc).isoformat()

    # Use stored hash; fall back to on-the-fly if record predates chain columns
    stored_hash = r.hash
    if not stored_hash:
        raw = f"{r.id}|{r.actor}|{r.created_at}"
        stored_hash = hashlib.sha256(raw.encode()).hexdigest()

    return {
        "id":           r.id,
        "actor":        r.actor or "system",
        "action":       r.action or "EVENT_PROCESSED",
        "entity_type":  r.entity_type or "USER",
        "entity_id":    r.entity_id,
        "resource":     resource,
        "details":      str(detail) if detail else "—",
        "outcome":      outcome,
        "risk_score":   risk_score,
        "hash":         stored_hash,
        "before_value": r.before_value,
        "after_value":  r.after_value,
        "category":     r.category or "system",
        "timestamp":    timestamp,
    }


@router.get("", status_code=200)
def get_audit_trail(
    actor:       Optional[str] = None,
    entity_type: Optional[str] = None,
    category:    Optional[str] = Query(None, description="'human', 'system', or omit for all"),
    limit:       int = Query(500, ge=1, le=2000),
    db:          Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        q = db.query(AuditLog)
        if actor and actor.strip():
            q = q.filter(AuditLog.actor.ilike(f"%{actor.strip()}%"))
        if entity_type and entity_type.strip() and entity_type.upper() != "ALL":
            q = q.filter(AuditLog.entity_type.ilike(entity_type.strip()))
        if category and category.lower() in ("human", "system"):
            q = q.filter(AuditLog.category == category.lower())
        rows = q.order_by(AuditLog.id.desc()).limit(limit).all()
        return [_row_to_dict(r) for r in rows]
    except Exception as e:
        logger.error(f"Audit query error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/verify-chain", status_code=200)
def verify_chain(
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Walks the last N records and re-computes each hash to detect tampering.
    Returns { valid: bool, checked: int, first_broken_id: int|null }
    """
    rows = db.query(AuditLog).filter(AuditLog.hash != None).order_by(AuditLog.id.asc()).limit(limit).all()
    if not rows:
        return {"valid": True, "checked": 0, "first_broken_id": None, "message": "No hashed records yet."}

    prev_hash = "GENESIS"
    for row in rows:
        ts = row.hash_ts if row.hash_ts else (row.created_at.isoformat() if row.created_at else "")
        expected = _compute_hash(prev_hash, row.actor, row.action, row.entity_type,
                                  row.entity_id, ts, row.detail or {})
        if row.hash != expected:
            return {
                "valid": False,
                "checked": rows.index(row) + 1,
                "first_broken_id": row.id,
                "message": f"Chain broken at record #{row.id}. Possible tampering detected.",
            }
        prev_hash = row.hash

    return {"valid": True, "checked": len(rows), "first_broken_id": None,
            "message": f"Chain intact — {len(rows)} records verified."}


@router.post("/log", status_code=201)
def write_audit_log(payload: dict, db: Session = Depends(get_db)):
    """HTTP endpoint for Electron agent or external service to write audit entries."""
    try:
        entry = write_audit(
            db,
            actor=payload.get("actor") or payload.get("user_id") or "agent",
            action=payload.get("action") or "AGENT_EVENT",
            entity_type=payload.get("entity_type") or payload.get("resource_type") or "ENDPOINT",
            entity_id=payload.get("entity_id"),
            detail=payload.get("detail") or payload.get("metadata") or {},
        )
        return _row_to_dict(entry)
    except Exception as e:
        logger.error(f"Audit log write error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/export", status_code=200)
def export_audit(
    format: str = "csv",
    category: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(AuditLog)
    if category and category.lower() in ("human", "system"):
        q = q.filter(AuditLog.category == category.lower())
    rows = q.order_by(AuditLog.id.desc()).limit(500).all()
    dicts = [_row_to_dict(r) for r in rows]

    if format.lower() == "pdf":
        return _export_pdf(dicts)

    header = "id,timestamp,actor,action,entity_type,resource,outcome,risk_score,category,sha256_hash\n"
    lines = [
        f'{d["id"]},{d["timestamp"]},{d["actor"]},{d["action"]},'
        f'{d["entity_type"]},{d["resource"]},{d["outcome"]},{d["risk_score"]},{d["category"]},{d["hash"]}'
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
    elements = [
        Paragraph("BTI Platform — Audit Trail Report", styles["Title"]),
        Paragraph(f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}  |  Records: {len(records)}", styles["Normal"]),
        Spacer(1, 12),
    ]

    headers = ["ID", "Timestamp", "Actor", "Action", "Entity", "Category", "Outcome", "Before → After"]
    data = [headers]
    for r in records[:200]:
        ts = r["timestamp"][:19].replace("T", " ") if r["timestamp"] else "—"
        before_after = "—"
        if r.get("before_value") or r.get("after_value"):
            b = json.dumps(r["before_value"] or {}, default=str)[:30]
            a = json.dumps(r["after_value"] or {}, default=str)[:30]
            before_after = f"{b} → {a}"
        data.append([
            str(r["id"]), ts, r["actor"][:22], r["action"][:28],
            r["entity_type"], r["category"], r["outcome"], before_after,
        ])

    col_widths = [28, 105, 90, 130, 60, 50, 60, 130]
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(TableStyle([
        ("BACKGROUND",     (0, 0), (-1, 0), colors.HexColor("#1e40af")),
        ("TEXTCOLOR",      (0, 0), (-1, 0), colors.white),
        ("FONTNAME",       (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE",       (0, 0), (-1, -1), 7),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f0f4ff")]),
        ("GRID",           (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5e1")),
        ("VALIGN",         (0, 0), (-1, -1), "MIDDLE"),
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
    r = db.query(AuditLog).filter(AuditLog.id == record_id).first()
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Audit record #{record_id} not found.")
    return _row_to_dict(r)
