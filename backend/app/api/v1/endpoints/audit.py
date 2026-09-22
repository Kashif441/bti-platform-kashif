"""
app/api/v1/endpoints/audit.py
M7 Audit & Compliance Log Exporters (CSV & PDF).
(Kashif: CSV export & data framing; Hamza: ReportLab PDF generation with cryptographic verification).
"""
import io
import hashlib
import logging
from datetime import datetime
from typing import Optional, List
from fastapi import APIRouter, Depends, Query, Response, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db

logger = logging.getLogger("bti.audit")
router = APIRouter(tags=["Audit & Compliance — M7"])


def generate_audit_pdf(rows: list) -> bytes:
    """
    Renders forensic audit log into PDF with tamper-evident SHA-256 checksum.
    (Hamza - Day 10 Deliverable).
    """
    try:
        from reportlab.lib.pagesizes import letter
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib import colors
    except ImportError:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="ReportLab package not installed. Run 'pip install reportlab' to enable PDF generation."
        )

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36
    )
    styles = getSampleStyleSheet()
    story = []

    # Title Banner
    title_style = ParagraphStyle(
        'AuditTitle',
        parent=styles['Heading1'],
        fontSize=18,
        leading=22,
        textColor=colors.HexColor('#0F172A'),
        spaceAfter=6
    )
    story.append(Paragraph("<b>BTI Platform — Forensic Compliance Audit Log</b>", title_style))
    story.append(Paragraph(f"<i>Export Generated: {datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S UTC')}</i>", styles['Normal']))
    story.append(Spacer(1, 14))

    # Table Data
    table_data = [["ID", "Actor", "Action", "Entity Type", "Timestamp"]]
    for r in rows[:100]:
        time_str = str(r[5])[:19] if len(r) > 5 and r[5] else "N/A"
        table_data.append([
            str(r[0]),
            str(r[1])[:16],
            str(r[2])[:20],
            str(r[3])[:14],
            time_str
        ])

    if len(table_data) == 1:
        table_data.append(["-", "No audit logs found", "-", "-", "-"])

    t = Table(table_data, colWidths=[40, 110, 150, 100, 140])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#0EA5E9')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 6),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#CBD5E1')),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.HexColor('#F8FAFC'), colors.white])
    ]))
    story.append(t)

    # Cryptographic Checksum Footer
    story.append(Spacer(1, 18))
    checksum = hashlib.sha256(str(rows).encode("utf-8")).hexdigest()
    story.append(Paragraph(
        f"<b>SHA-256 Tamper Verification Hash:</b> <font color='#64748B'>{checksum}</font>",
        styles['Normal']
    ))

    doc.build(story)
    buffer.seek(0)
    return buffer.getvalue()


@router.get("", response_model=List[dict])
@router.get("/", response_model=List[dict])
def list_audit_logs(
    actor: Optional[str] = Query(None),
    entity_type: Optional[str] = Query(None),
    from_date: Optional[str] = Query(None, alias="from"),
    to_date: Optional[str] = Query(None, alias="to"),
    limit: int = Query(100, le=500),
    db: Session = Depends(get_db)
):
    """Returns real audit trail records from PostgreSQL database."""
    sql = "SELECT id, actor, action, entity_type, entity_id, created_at FROM audit_log WHERE 1=1"
    params = {}
    if actor:
        sql += " AND actor ILIKE :actor"
        params["actor"] = f"%{actor}%"
    if entity_type and entity_type.upper() != "ALL":
        sql += " AND entity_type = :entity_type"
        params["entity_type"] = entity_type
    sql += " ORDER BY created_at DESC LIMIT :limit"
    params["limit"] = limit

    try:
        rows = db.execute(text(sql), params).fetchall()
        return [
            {
                "id": r[0],
                "actor": r[1],
                "action": r[2],
                "entity_type": r[3],
                "entity_id": r[4],
                "created_at": r[5].isoformat() if hasattr(r[5], "isoformat") else str(r[5])
            }
            for r in rows
        ]
    except Exception as e:
        logger.error(f"Audit log fetch failed: {e}")
        return []


@router.get("/export")
def export_audit_logs(
    format: str = Query("csv", pattern="^(csv|pdf)$"),
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/audit/export?format=csv|pdf
    Exports immutable audit log records.
    - format=csv: tabular spreadsheet data (Kashif)
    - format=pdf: professional compliance document with SHA-256 checksum (Hamza)
    """
    sql = text("SELECT id, actor, action, entity_type, entity_id, created_at FROM audit_log ORDER BY created_at DESC LIMIT 1000")
    try:
        rows = db.execute(sql).fetchall()
    except Exception as e:
        logger.error(f"Audit log query failed: {e}")
        db.rollback()
        rows = []

    if format.lower() == "csv":
        import pandas as pd
        df = pd.DataFrame(rows, columns=["ID", "Actor", "Action", "Entity Type", "Entity ID", "Created At"])
        output = io.StringIO()
        df.to_csv(output, index=False)
        return Response(
            content=output.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=bti_audit_log.csv"}
        )

    elif format.lower() == "pdf":
        try:
            pdf_bytes = generate_audit_pdf(rows)
            return Response(
                content=pdf_bytes,
                media_type="application/pdf",
                headers={"Content-Disposition": "attachment; filename=bti_forensic_audit_report.pdf"}
            )
        except HTTPException:
            raise
        except Exception as pdf_err:
            logger.error(f"Failed to generate forensic PDF: {pdf_err}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"PDF generation failed: {str(pdf_err)}"
            )

    raise HTTPException(status_code=400, detail="Invalid export format. Must be 'csv' or 'pdf'.")
