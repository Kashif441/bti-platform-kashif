"""
M7 - Audit & Compliance Engine endpoints.

NOTE: route order matters - `/export` must be declared before `/{record_id}`.
There is intentionally no PUT/PATCH/DELETE route: the log is insert-only.
"""
import json
import math
from datetime import datetime, timedelta, timezone
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.audit_schema import AuditLogCreate, AuditLogPage, AuditLogResponse
from app.services import audit_service
from app.services.pdf_report import build_table_pdf

router = APIRouter()

MAX_PAGE_SIZE = 200


def _parse_bound(value: Optional[str], end: bool = False) -> Optional[datetime]:
    """
    Accepts 'YYYY-MM-DD' or a full ISO-8601 datetime. Naive values are treated as UTC.
    For a date-only `to` value the bound is the start of the NEXT day, so the whole day is included.
    """
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=422, detail=f"Invalid date '{value}'. Use YYYY-MM-DD or ISO-8601.")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    if end and len(value) <= 10:
        parsed += timedelta(days=1)
    return parsed


def _csv_safe(value: object) -> object:
    """Neutralise spreadsheet formula injection (actor/detail are user-controlled)."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


@router.post("/log", response_model=AuditLogResponse, status_code=status.HTTP_201_CREATED)
def create_audit_log(payload: AuditLogCreate, db: Session = Depends(get_db)):
    """Internal helper route (used by out-of-process callers such as the Electron agent)."""
    return audit_service.write_audit(
        db,
        actor=payload.actor,
        action=payload.action,
        entity_type=payload.entity_type,
        entity_id=payload.entity_id,
        detail=payload.detail,
    )


@router.get("", response_model=AuditLogPage)
def list_audit(
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    actor: Optional[str] = None,
    action: Optional[str] = None,
    from_: Optional[str] = Query(None, alias="from", description="YYYY-MM-DD or ISO datetime (inclusive)"),
    to: Optional[str] = Query(None, description="YYYY-MM-DD (inclusive day) or ISO datetime (exclusive)"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=MAX_PAGE_SIZE),
    db: Session = Depends(get_db),
):
    rows, total = audit_service.query_audit(
        db,
        entity_type=entity_type,
        entity_id=entity_id,
        date_from=_parse_bound(from_),
        date_to=_parse_bound(to, end=True),
        actor=actor,
        action=action,
        page=page,
        page_size=page_size,
    )
    return AuditLogPage(
        items=rows,
        total=total,
        page=page,
        page_size=page_size,
        pages=max(1, math.ceil(total / page_size)),
    )


@router.get("/export")
def export_audit(
    fmt: str = Query("csv", alias="format", pattern="^(csv|pdf)$"),
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    from_: Optional[str] = Query(None, alias="from"),
    to: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Download the filtered audit range as CSV (pandas) or PDF (ReportLab)."""
    rows = audit_service.export_audit(
        db,
        entity_type=entity_type,
        entity_id=entity_id,
        date_from=_parse_bound(from_),
        date_to=_parse_bound(to, end=True),
    )
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    records = [
        {
            "id": r.id,
            "created_at": r.created_at.isoformat() if r.created_at else "",
            "actor": r.actor,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id or "",
            "detail": json.dumps(r.detail or {}, sort_keys=True),
        }
        for r in rows
    ]

    if fmt == "csv":
        columns = ["id", "created_at", "actor", "action", "entity_type", "entity_id", "detail"]
        df = pd.DataFrame(records, columns=columns)
        for col in ("actor", "action", "entity_type", "entity_id", "detail"):
            df[col] = df[col].map(_csv_safe)
        return Response(
            content=df.to_csv(index=False),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="audit_export_{stamp}.csv"'},
        )

    subtitle = f"{len(records)} record(s)"
    if from_ or to:
        subtitle += f" | range: {from_ or '...'} to {to or '...'}"
    if entity_type:
        subtitle += f" | entity_type: {entity_type}"
    if entity_id:
        subtitle += f" | entity_id: {entity_id}"
    pdf = build_table_pdf(
        title="BTI Audit Log Export",
        subtitle=subtitle,
        headers=["ID", "Timestamp (UTC)", "Actor", "Action", "Entity", "Entity ID", "Detail"],
        rows=[
            [r["id"], r["created_at"][:19].replace("T", " "), r["actor"], r["action"],
             r["entity_type"], r["entity_id"], r["detail"]]
            for r in records
        ],
        col_widths_mm=[12, 34, 42, 32, 24, 20, 113],
    )
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="audit_export_{stamp}.pdf"'},
    )


@router.get("/{record_id}", response_model=AuditLogResponse)
def get_audit(record_id: int, db: Session = Depends(get_db)):
    record = audit_service.get_audit_record(db, record_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"Audit record {record_id} not found")
    return record
