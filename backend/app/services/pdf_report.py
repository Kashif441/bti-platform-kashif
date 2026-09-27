"""
Shared PDF table-report utility (ReportLab).
Used by M7 (audit export) and reusable by M8 (heatmap report).
"""
from datetime import datetime, timezone
from io import BytesIO
from typing import List, Optional, Sequence
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def build_table_pdf(
    title: str,
    headers: Sequence[str],
    rows: Sequence[Sequence[object]],
    subtitle: Optional[str] = None,
    col_widths_mm: Optional[Sequence[float]] = None,
) -> bytes:
    """Render a landscape A4 table report and return the PDF bytes."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=12 * mm,
        rightMargin=12 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=title,
    )
    styles = getSampleStyleSheet()
    cell = ParagraphStyle("cell", parent=styles["BodyText"], fontSize=7, leading=9)
    head = ParagraphStyle("head", parent=cell, textColor=colors.white, fontName="Helvetica-Bold")

    story: List = [Paragraph(escape(title), styles["Title"])]
    generated = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    story.append(Paragraph(escape(f"Generated {generated}" + (f" | {subtitle}" if subtitle else "")), styles["Normal"]))
    story.append(Spacer(1, 6 * mm))

    data = [[Paragraph(escape(str(h)), head) for h in headers]]
    for row in rows:
        data.append([Paragraph(escape(str(c if c is not None else "")), cell) for c in row])
    if len(data) == 1:
        data.append([Paragraph("No records match the selected filters.", cell)] + [""] * (len(headers) - 1))

    widths = [w * mm for w in col_widths_mm] if col_widths_mm else None
    table = Table(data, colWidths=widths, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1f2937")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f3f4f6")]),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#d1d5db")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(table)

    def footer(canvas, d):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.drawRightString(landscape(A4)[0] - 12 * mm, 8 * mm, f"BTI Audit & Compliance - page {d.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
