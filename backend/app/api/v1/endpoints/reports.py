"""
app/api/v1/endpoints/reports.py
PDF and CSV report generation using ReportLab.
"""
import csv
import io
import logging
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import User, UserRole
from app.models.alert import Alert
from app.models.audit import AuditLog
from app.models.incident import IncidentCase
from app.models.risk import RiskScore
from app.api.v1.endpoints.auth import get_current_user
from app.services.risk_engine import sigmoid_transform, to_display_score, classify_band

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Reports"])

_MANAGER_ROLES = (UserRole.admin, UserRole.it_head, UserRole.manager)
_FORMAT = Query("pdf", pattern="^(pdf|csv)$")


def _require_manager(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in _MANAGER_ROLES:
        raise HTTPException(status_code=403, detail="Manager, IT Head, or Admin access required.")
    return current_user


def _fmt_dt(dt) -> str:
    return dt.strftime("%Y-%m-%d %H:%M") if dt else "—"


def _pdf(title: str, headers: list, rows: list, widths: list, note: str = "") -> io.BytesIO:
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
    from xml.sax.saxutils import escape

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=1.5 * cm, rightMargin=1.5 * cm,
                            topMargin=1.8 * cm, bottomMargin=1.8 * cm, title=title)
    h = ParagraphStyle("h", fontSize=15, fontName="Helvetica-Bold", spaceAfter=4, textColor=colors.HexColor("#0f172a"))
    sub = ParagraphStyle("s", fontSize=9, fontName="Helvetica", spaceAfter=10, textColor=colors.HexColor("#64748b"))
    cell = ParagraphStyle("c", fontSize=8, fontName="Helvetica", leading=10, textColor=colors.HexColor("#0f172a"))

    page_w = landscape(A4)[0] - 3 * cm
    total = sum(widths)
    col_w = [page_w * w / total for w in widths]
    data = [headers] + [[Paragraph(escape(str(v)), cell) for v in r] for r in rows]

    t = Table(data, colWidths=col_w, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, 0), 8),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e2e8f0")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    elements = [
        Paragraph("BTI Platform — Behavioral Threat Intelligence", h),
        Paragraph(f"{escape(title)} · Generated {datetime.utcnow().strftime('%Y-%m-%d %H:%M UTC')}", sub),
    ]
    if note:
        elements.append(Paragraph(escape(note), sub))
    elements += [Spacer(1, 4), t]
    doc.build(elements)
    buf.seek(0)
    return buf


def _respond(fmt: str, name: str, title: str, headers: list, rows: list, widths: list, note: str = ""):
    stamp = datetime.utcnow().strftime("%Y%m%d")
    if fmt == "csv":
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow(headers)
        w.writerows(rows)
        return StreamingResponse(iter([out.getvalue()]), media_type="text/csv",
                                 headers={"Content-Disposition": f'attachment; filename="bti_{name}_{stamp}.csv"'})
    body = rows or [["No records in this period"] + [""] * (len(headers) - 1)]
    return StreamingResponse(_pdf(title, headers, body, widths, note), media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="bti_{name}_{stamp}.pdf"'})


def _cap_note(shown: int, total: int) -> str:
    return f"Showing the newest {shown} of {total} records." if total > shown else ""


@router.get("/incidents/pdf")
def export_incidents(days: int = Query(30, ge=1, le=365), format: str = _FORMAT,
                     db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
    since = datetime.utcnow() - timedelta(days=days)
    q = db.query(IncidentCase).filter(IncidentCase.created_at >= since)
    total = q.count()
    cases = q.order_by(IncidentCase.created_at.desc()).limit(1000).all()
    rows = [[c.case_number, c.user_id, (c.severity or "—").upper(), (c.status or "—").upper(),
             f"{float(c.risk_score):.0f}" if c.risk_score is not None else "—",
             c.assigned_to or "Unassigned", _fmt_dt(c.created_at), c.summary or "—"] for c in cases]
    return _respond(format, "incidents", f"Incident Report — last {days} days ({total} cases)",
                    ["Case", "User", "Severity", "Status", "Score at detection", "Assigned", "Created", "Summary"],
                    rows, [10, 10, 7, 8, 7, 10, 10, 38], _cap_note(len(cases), total))


@router.get("/alerts/pdf")
def export_alerts(days: int = Query(7, ge=1, le=365), format: str = _FORMAT,
                  db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
    since = datetime.utcnow() - timedelta(days=days)
    q = db.query(Alert).filter(Alert.created_at >= since)
    total = q.count()
    alerts = q.order_by(Alert.created_at.desc()).limit(2000).all()
    rows = [[str(a.id), a.user_id, a.risk_band or "—",
             f"{float(a.risk_score):.0f}" if a.risk_score is not None else "—",
             getattr(a.status, "value", a.status) or "—",
             "Acknowledged" if a.resolved_at else "Open", _fmt_dt(a.created_at), a.message or "—"] for a in alerts]
    return _respond(format, "alerts", f"Alert Report — last {days} days ({total} alerts)",
                    ["ID", "User", "Band", "Score", "Dispatch", "State", "Created", "Message"],
                    rows, [5, 11, 7, 5, 8, 9, 11, 44], _cap_note(len(alerts), total))


@router.get("/audit/pdf")
def export_audit(days: int = Query(30, ge=1, le=365), format: str = _FORMAT,
                 db: Session = Depends(get_db), current_user: User = Depends(_require_manager)):
    since = datetime.utcnow() - timedelta(days=days)
    q = db.query(AuditLog).filter(AuditLog.created_at >= since)
    total = q.count()
    logs = q.order_by(AuditLog.id.desc()).limit(3000).all()
    rows = [[str(e.id), e.actor or "—", e.action or "—", f"{e.entity_type or ''} {e.entity_id or ''}".strip() or "—",
             e.category or "system", _fmt_dt(e.created_at), "yes" if e.hash else "no"] for e in logs]
    return _respond(format, "audit", f"Audit Log — last {days} days ({total} entries)",
                    ["#", "Actor", "Action", "Entity", "Category", "Time", "Hashed"],
                    rows, [5, 20, 25, 14, 9, 14, 6], _cap_note(len(logs), total))


@router.get("/risk-summary/pdf")
def export_risk_summary(format: str = _FORMAT, db: Session = Depends(get_db),
                        current_user: User = Depends(_require_manager)):
    """Users currently at HIGH or CRITICAL risk, using each user's latest combined score
    (the same number shown on profiles and the heatmap)."""
    latest = (db.query(RiskScore.user_id, func.max(RiskScore.id).label("rid"))
              .filter(RiskScore.raw_score_r.isnot(None)).group_by(RiskScore.user_id).subquery())
    scores = db.query(RiskScore).join(latest, RiskScore.id == latest.c.rid).all()

    open_alerts = dict(db.query(Alert.user_id, func.count(Alert.id)).filter(Alert.resolved_at.is_(None))
                       .group_by(Alert.user_id).all())
    open_cases = dict(db.query(IncidentCase.user_id, func.count(IncidentCase.id))
                      .filter(func.lower(IncidentCase.status).notin_(["resolved", "dismissed", "closed"]))
                      .group_by(IncidentCase.user_id).all())

    entries = []
    for r in scores:
        s = to_display_score(sigmoid_transform(r.raw_score_r))
        band = classify_band(s)
        if band in ("HIGH", "CRITICAL"):
            entries.append((s, [r.user_id, str(s), band, f"{r.signal_a:.2f} / {r.signal_b:.2f} / {r.signal_c:.2f} / {r.signal_d:.2f}",
                                str(open_alerts.get(r.user_id, 0)), str(open_cases.get(r.user_id, 0)), _fmt_dt(r.computed_at)]))
    entries.sort(key=lambda e: e[0], reverse=True)
    rows = [e[1] for e in entries]
    return _respond(format, "risk_summary", f"Risk Summary — {len(rows)} users at HIGH or CRITICAL risk",
                    ["User", "Current score", "Band", "Signals A / B / C / D", "Open alerts", "Open cases", "Last scored"],
                    rows, [16, 9, 9, 22, 9, 9, 14],
                    "Current score is each user's latest combined risk score. CRITICAL is 80+, HIGH is 60–79.")
