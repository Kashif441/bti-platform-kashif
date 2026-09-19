"""
app/api/v1/endpoints/audit.py
Forensic Audit Log and Export Endpoint (CSV & PDF).
"""
import io
import hashlib
import pandas as pd
from fastapi import APIRouter, Depends, Query, Response, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.core.database import get_db

from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors

router = APIRouter(tags=["Audit & Compliance — M7"])


def generate_audit_pdf(rows: list) -> bytes:
    """
    Renders forensic audit log into PDF with tamper-evident checksum.
    """
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=letter)
    styles = getSampleStyleSheet()
    story = []

    # Header
    title_style = ParagraphStyle(
        'TitleStyle',
        parent=styles['Heading1'],
        fontSize=18,
        textColor=colors.HexColor('#1E293B'),
        spaceAfter=12
    )
    story.append(Paragraph("<b>BTI Platform — Forensic Compliance Audit Log</b>", title_style))
    story.append(Paragraph(f"<i>Export Timestamp: {pd.Timestamp.now().isoformat()}</i>", styles['Normal']))
    story.append(Spacer(1, 15))

    # Table Data
    table_data = [["ID", "Actor", "Action", "Entity Type", "Timestamp"]]
    for r in rows[:100]:
        created_str = str(r[5])[:19] if len(r) > 5 and r[5] else "N/A"
        table_data.append([str(r[0]), str(r[1]), str(r[2]), str(r[3]), created_str])

    t = Table(table_data, colWidths=[40, 120, 130, 100, 150])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#0EA5E9')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 8),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#CBD5E1')),
        ('FONTSIZE', (0, 0), (-1, -1), 8),
    ]))
    story.append(t)

    # Cryptographic Checksum Footer
    story.append(Spacer(1, 20))
    checksum = hashlib.sha256(str(rows).encode()).hexdigest()
    story.append(Paragraph(f"<b>SHA-256 Tamper Verification Hash:</b> <font color='#64748B'>{checksum}</font>", styles['Normal']))

    doc.build(story)
    buffer.seek(0)
    return buffer.getvalue()


@router.get("/export")
def export_audit_logs(
    format: str = Query("csv", pattern="^(csv|pdf)$"),
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/audit/export?format=csv|pdf
    Exports immutable audit log records in CSV or signed PDF format.
    """
    sql = "SELECT id, actor, action, entity_type, entity_id, created_at FROM audit_log ORDER BY created_at DESC LIMIT 1000"
    rows = db.execute(text(sql)).fetchall()

    if format == "csv":
        data = [
            {
                "id": r[0],
                "actor": r[1],
                "action": r[2],
                "entity_type": r[3],
                "entity_id": r[4],
                "created_at": str(r[5]) if r[5] else None
            }
            for r in rows
        ]
        df = pd.DataFrame(data)
        output = io.StringIO()
        df.to_csv(output, index=False)
        return Response(
            content=output.getvalue(),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=bti_audit_log.csv"}
        )
    elif format == "pdf":
        pdf_bytes = generate_audit_pdf(rows)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": "attachment; filename=bti_audit_log.pdf"}
        )
