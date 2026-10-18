"""
app/api/v1/endpoints/reports.py
PDF and CSV report generation using ReportLab.
"""
import csv
import io
import logging
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import User, UserRole
from app.models.alert import Alert
from app.models.audit import AuditLog
from app.models.incident import IncidentCase
from app.api.v1.endpoints.auth import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Reports"])

_MANAGER_ROLES = (UserRole.admin, UserRole.it_head, UserRole.manager)


def _require_manager(current_user: User):
    from fastapi import HTTPException
    if current_user.role not in _MANAGER_ROLES:
        raise HTTPException(status_code=403, detail="Manager, IT Head, or Admin access required.")


# ── PDF helpers ───────────────────────────────────────────────────────────────

def _make_pdf_buffer(title: str, rows: list[list], headers: list[str]) -> io.BytesIO:
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4),
                            leftMargin=1.5 * cm, rightMargin=1.5 * cm,
                            topMargin=2 * cm, bottomMargin=2 * cm)

    styles = getSampleStyleSheet()
    heading = ParagraphStyle("heading", fontSize=16, fontName="Helvetica-Bold",
                             spaceAfter=6, textColor=colors.HexColor("#1e293b"))
    sub = ParagraphStyle("sub", fontSize=9, fontName="Helvetica",
                         spaceAfter=14, textColor=colors.HexColor("#64748b"))

    elements = [
        Paragraph("BTI Platform — Behavioral Threat Intelligence", heading),
        Paragraph(f"{title}  ·  Generated: {datetime.utcnow().strftime('%Y-%m-%d %H:%M UTC')}",
                  sub),
        Spacer(1, 0.3 * cm),
    ]

    table_data = [headers] + rows
    col_count = len(headers)
    page_width = landscape(A4)[0] - 3 * cm
    col_width = page_width / col_count

    t = Table(table_data, colWidths=[col_width] * col_count, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4f46e5")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, 0), 9),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
        ("TOPPADDING", (0, 0), (-1, 0), 8),
        ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
        ("FONTSIZE", (0, 1), (-1, -1), 8),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e2e8f0")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 1), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 5),
    ]))
    elements.append(t)

    doc.build(elements)
    buf.seek(0)
    return buf


# ── Incidents PDF ─────────────────────────────────────────────────────────────

@router.get("/incidents/pdf")
def export_incidents_pdf(
    days: int = Query(default=30, ge=1, le=365, description="Days of history to include"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download a PDF listing all incidents from the past N days."""
    _require_manager(current_user)

    since = datetime.utcnow() - timedelta(days=days)
    cases = (
        db.query(IncidentCase)
        .filter(IncidentCase.created_at >= since)
        .order_by(IncidentCase.created_at.desc())
        .limit(500)
        .all()
    )

    headers = ["Case #", "User ID", "Severity", "Status", "Risk Score", "Assigned To", "Created At", "Summary"]
    rows = [
        [
            c.case_number,
            c.user_id,
            c.severity.upper() if c.severity else "—",
            c.status.upper() if c.status else "—",
            f"{float(c.risk_score):.1f}" if c.risk_score is not None else "—",
            c.assigned_to or "Unassigned",
            c.created_at.strftime("%Y-%m-%d %H:%M") if c.created_at else "—",
            (c.summary[:60] + "…") if c.summary and len(c.summary) > 60 else (c.summary or "—"),
        ]
        for c in cases
    ]

    buf = _make_pdf_buffer(f"Incident Report — Last {days} Days ({len(cases)} cases)", rows, headers)
    filename = f"bti_incidents_{datetime.utcnow().strftime('%Y%m%d')}.pdf"
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ── Alerts PDF ────────────────────────────────────────────────────────────────

@router.get("/alerts/pdf")
def export_alerts_pdf(
    days: int = Query(default=7, ge=1, le=90, description="Days of history to include"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download a PDF listing all alerts from the past N days."""
    _require_manager(current_user)

    since = datetime.utcnow() - timedelta(days=days)
    alerts = (
        db.query(Alert)
        .filter(Alert.created_at >= since)
        .order_by(Alert.created_at.desc())
        .limit(1000)
        .all()
    )

    headers = ["ID", "User ID", "Risk Band", "Risk Score", "Status", "Created At", "Message"]
    rows = [
        [
            str(a.id),
            a.user_id,
            a.risk_band or "—",
            f"{float(a.risk_score):.1f}" if a.risk_score is not None else "—",
            a.status.value if hasattr(a.status, "value") else str(a.status),
            a.created_at.strftime("%Y-%m-%d %H:%M") if a.created_at else "—",
            (a.message[:60] + "…") if a.message and len(a.message) > 60 else (a.message or "—"),
        ]
        for a in alerts
    ]

    buf = _make_pdf_buffer(f"Alert Report — Last {days} Days ({len(alerts)} alerts)", rows, headers)
    filename = f"bti_alerts_{datetime.utcnow().strftime('%Y%m%d')}.pdf"
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})


# ── Audit Log PDF ─────────────────────────────────────────────────────────────

@router.get("/audit/pdf")
def export_audit_pdf(
    days: int = Query(default=30, ge=1, le=90, description="Days of history to include"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download an audit log as PDF for the past N days."""
    _require_manager(current_user)

    since = datetime.utcnow() - timedelta(days=days)
    logs = (
        db.query(AuditLog)
        .filter(AuditLog.created_at >= since)
        .order_by(AuditLog.created_at.desc())
        .limit(2000)
        .all()
    )

    headers = ["#", "Actor", "Action", "Entity", "Timestamp"]
    rows = [
        [
            str(entry.id),
            str(entry.actor or "")[:30],
            str(entry.action or ""),
            f"{entry.entity_type or ''} {entry.entity_id or ''}".strip(),
            entry.created_at.strftime("%Y-%m-%d %H:%M:%S") if entry.created_at else "",
        ]
        for entry in logs
    ]

    if not rows:
        rows = [["—", "No audit entries in this period", "—", "—", "—"]]

    title = f"Audit Log Export — Last {days} Days ({len(logs)} entries)"
    buf = _make_pdf_buffer(title, rows, headers)
    filename = f"bti_audit_{datetime.utcnow().strftime('%Y%m%d')}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── Risk Summary PDF ──────────────────────────────────────────────────────────

@router.get("/risk-summary/pdf")
def export_risk_summary_pdf(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Download a PDF with current user risk summary (open HIGH/CRITICAL alerts per user)."""
    _require_manager(current_user)

    from sqlalchemy import func as sqlfunc
    from app.models.alert import AlertStatus

    rows_raw = (
        db.query(Alert.user_id,
                 Alert.risk_band,
                 sqlfunc.count(Alert.id).label("count"),
                 sqlfunc.max(Alert.risk_score).label("max_score"))
        .filter(Alert.resolved_at == None,  # noqa: E711 — open alerts
                Alert.risk_band.in_(["HIGH", "CRITICAL"]))
        .group_by(Alert.user_id, Alert.risk_band)
        .order_by(sqlfunc.max(Alert.risk_score).desc())
        .limit(200)
        .all()
    )

    headers = ["User ID", "Risk Band", "Open Alerts", "Max Risk Score"]
    rows = [
        [r.user_id, r.risk_band, str(r.count), f"{float(r.max_score):.1f}" if r.max_score else "—"]
        for r in rows_raw
    ]

    if not rows:
        rows = [["No open HIGH/CRITICAL alerts", "—", "—", "—"]]

    buf = _make_pdf_buffer(f"Risk Summary — Open HIGH/CRITICAL Alerts ({len(rows_raw)} users)", rows, headers)
    filename = f"bti_risk_summary_{datetime.utcnow().strftime('%Y%m%d')}.pdf"
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})
