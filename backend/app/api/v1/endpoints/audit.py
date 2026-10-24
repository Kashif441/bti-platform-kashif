"""
app/api/v1/endpoints/audit.py
M7 Audit Trail — tamper-evident chain, human/system categorisation, before/after state.
Records are written only through audit_service.write_audit; this router is read-only.
"""
import csv
import io
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.audit import AuditLog
from app.models.user import User, UserRole
from app.api.v1.endpoints.auth import get_current_user
from app.services.audit_service import verify_audit_chain

logger = logging.getLogger("bti.audit")
router = APIRouter(tags=["Audit — M7"])

_AUDIT_ROLES = (UserRole.admin, UserRole.it_head, UserRole.manager)


def _require_auditor(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in _AUDIT_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Audit trail access is restricted")
    return current_user


def _outcome(action: str, detail: dict) -> str:
    if detail.get("risk_band"):
        return str(detail["risk_band"]).upper()
    a = (action or "").upper()
    if "FAILED" in a or "MISSED" in a:
        return "FAILED"
    if "SUSPEND" in a or "FORCE_LOGOUT" in a:
        return "ENFORCED"
    return "OK"


def _row_to_dict(r: AuditLog) -> dict:
    detail = r.detail if isinstance(r.detail, dict) else {}
    score = detail.get("display_score")
    return {
        "id":           r.id,
        "actor":        r.actor or "system",
        "action":       r.action or "EVENT",
        "entity_type":  r.entity_type,
        "entity_id":    r.entity_id,
        "resource":     f"{r.entity_type}/{r.entity_id}" if r.entity_id else (r.entity_type or None),
        "detail":       detail,
        "outcome":      _outcome(r.action, detail),
        "risk_score":   float(score) if score is not None else None,
        "hash":         r.hash,
        "before_value": r.before_value,
        "after_value":  r.after_value,
        "category":     r.category or "system",
        "timestamp":    r.created_at.isoformat() if r.created_at else None,
    }


def _query(db: Session, category: Optional[str], days: Optional[int], actor: Optional[str], action: Optional[str]):
    q = db.query(AuditLog)
    if category in ("human", "system"):
        q = q.filter(AuditLog.category == category)
    if days:
        q = q.filter(AuditLog.created_at >= datetime.now(timezone.utc) - timedelta(days=days))
    if actor:
        q = q.filter(AuditLog.actor == actor)
    if action:
        q = q.filter(AuditLog.action == action)
    return q


@router.get("", status_code=200)
def get_audit_trail(
    category: Optional[str] = Query(None, description="'human' or 'system'"),
    days:     Optional[int] = Query(None, ge=1, le=3650),
    actor:    Optional[str] = None,
    action:   Optional[str] = None,
    limit:    int = Query(500, ge=1, le=2000),
    db:       Session = Depends(get_db),
    current_user: User = Depends(_require_auditor),
):
    q = _query(db, category, days, actor, action)
    total = q.count()
    rows = q.order_by(AuditLog.id.desc()).limit(limit).all()

    base = _query(db, category, days, None, None)
    actors = (base.with_entities(AuditLog.actor, func.count(AuditLog.id), func.max(AuditLog.created_at))
              .group_by(AuditLog.actor).order_by(func.count(AuditLog.id).desc()).all())
    actions = [a for (a,) in base.with_entities(AuditLog.action).distinct().order_by(AuditLog.action).all() if a]
    return {
        "total": total,
        "items": [_row_to_dict(r) for r in rows],
        "actors": [{"actor": a or "system", "count": n, "last_seen": t.isoformat() if t else None} for a, n, t in actors],
        "actions": actions,
    }


@router.get("/verify-chain", status_code=200)
def verify_chain(db: Session = Depends(get_db), current_user: User = Depends(_require_auditor)):
    return verify_audit_chain(db)


@router.get("/export", status_code=200)
def export_audit(
    format: str = "csv",
    category: Optional[str] = None,
    days: Optional[int] = Query(None, ge=1, le=3650),
    actor: Optional[str] = None,
    action: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_auditor),
):
    rows = _query(db, category, days, actor, action).order_by(AuditLog.id.desc()).limit(2000).all()
    dicts = [_row_to_dict(r) for r in rows]
    if format.lower() == "pdf":
        return _export_pdf(dicts)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["id", "timestamp", "actor", "action", "entity_type", "entity_id", "outcome", "category", "detail", "sha256_hash"])
    for d in dicts:
        writer.writerow([d["id"], d["timestamp"], d["actor"], d["action"], d["entity_type"], d["entity_id"],
                         d["outcome"], d["category"], json.dumps(d["detail"], default=str), d["hash"] or ""])
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=bti_audit_export.csv"})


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
    data = [["ID", "Timestamp", "Actor", "Action", "Entity", "Category", "Outcome", "Before → After"]]
    for r in records[:500]:
        ts = r["timestamp"][:19].replace("T", " ") if r["timestamp"] else "—"
        before_after = "—"
        if r.get("before_value") or r.get("after_value"):
            before_after = f"{json.dumps(r['before_value'] or {}, default=str)[:30]} → {json.dumps(r['after_value'] or {}, default=str)[:30]}"
        data.append([str(r["id"]), ts, (r["actor"] or "")[:22], (r["action"] or "")[:28],
                     r["entity_type"] or "—", r["category"], r["outcome"], before_after])

    tbl = Table(data, colWidths=[28, 105, 90, 130, 60, 50, 60, 130], repeatRows=1)
    tbl.setStyle(TableStyle([
        ("BACKGROUND",     (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("TEXTCOLOR",      (0, 0), (-1, 0), colors.white),
        ("FONTNAME",       (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE",       (0, 0), (-1, -1), 7),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("GRID",           (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5e1")),
        ("VALIGN",         (0, 0), (-1, -1), "MIDDLE"),
    ]))
    elements.append(tbl)
    doc.build(elements)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": "attachment; filename=bti_audit_report.pdf"})


@router.get("/{record_id}", status_code=200)
def get_audit_record(record_id: int, db: Session = Depends(get_db), current_user: User = Depends(_require_auditor)):
    r = db.query(AuditLog).filter(AuditLog.id == record_id).first()
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Audit record #{record_id} not found.")
    return _row_to_dict(r)
