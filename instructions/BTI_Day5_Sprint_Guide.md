# 🚀 BTI Platform  Day 5 Sprint Guide
**Date:** 2026-09-17 (Day 5 of 15)  
**Phase:** Phase 2 - Core ML Pipeline  
**Theme:** M3 Live Anomaly API + M2 Baseline REST + M6 Multi-Channel Alerting  
**Branch:** `feature/moueed-m3-m4-m5`  

---

## 🎯 Day 5 Goal & Overview

By the end of Day 5, the BTI Platform will have:
1. **Live M3 Anomaly Scoring API (Moueed):** `POST /api/v1/anomaly/predict` calls both models in real-time, fuses them into **Signal A** = `max(IF_score, LSTM_score)`, persists every result to the new `anomaly_scores` table (Migration 008), and exposes score history via timeline endpoints.
2. **M2 Baseline REST API + Scheduler (Kashif):** Full `GET /baseline/{user_id}`, `POST /baseline/{user_id}/reset`, `POST /baseline/{user_id}/recompute` endpoints wired to the existing `BaselineService`. APScheduler nightly job at `00:00 UTC` recomputes baselines for all active users. CSV log upload fallback via `POST /ingestion/upload`.
3. **M6 Multi-Channel Alert Dispatcher (Hamza):** Migration 009 (`alerts` + `alert_channel_log`), `AlertDispatcher` service routing by risk band (CRITICAL/HIGH → Email + Slack, MEDIUM → Slack, LOW → Dashboard), and `POST /alerts/dispatch` endpoint.

---

## 👥 Task Breakdown by Developer

```
                    ┌────────────────────────────────────────────────────────┐
                    │                      DAY 5 SPRINT                      │
                    └────────────────────────────────────────────────────────┘
                                 │                           │
          ┌──────────────────────┼───────────────────────────┼──────────────────────┐
          ▼                      ▼                           ▼                      ▼
   👤 Moueed (ML/M3)      👤 Kashif (M2+M1)          👤 Hamza (M6)          👥 End of Day Sync
  - Migration 008:        - GET /baseline/{id}        - Migration 009:       - M demos predict
    anomaly_scores        - POST /baseline/reset         alerts +               endpoint + DB row
  - POST /anomaly/        - POST /baseline/              alert_channel_log    - K demos scheduler
    predict (Signal A)      recompute                 - alert_dispatcher.py    startup log line
  - GET /anomaly/         - APScheduler nightly       - send_email() HTML    - H demos email +
    scores/{id}             00:00 job                 - send_slack()           Slack fired on
  - GET /anomaly/         - POST /ingestion/          - POST /alerts/          test call
    scores/{id}/timeline    upload (CSV fallback)       dispatch
```

---

## 👤 Moueed's Tasks (M3 - Live Anomaly Scoring API)

### Prerequisites Check
Confirm from Day 4 that these are working:
- `app.state.if_service` and `app.state.lstm_service` load at startup ✅
- `test_ml_inference.py` passes both model smoke tests ✅
- `alembic current` shows migration `007` at head ✅

---

### Task 1: Create `backend/app/models/anomaly.py`

SQLAlchemy model for the `anomaly_scores` table. Stores every ML inference result with full feature snapshot for audit and explainability:

```python
"""
app/models/anomaly.py
Anomaly Scores - persistent record of every ML inference result.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, JSON
from app.core.database import Base


class AnomalyScore(Base):
    __tablename__ = "anomaly_scores"

    id              = Column(Integer, primary_key=True, index=True)
    user_id         = Column(String, nullable=False, index=True)

    # Raw model outputs
    if_score        = Column(Float, nullable=False)    # IsolationForest score [0,1]
    lstm_score      = Column(Float, nullable=False)    # LSTM reconstruction [0,1]

    # Fused Signal A
    signal_a        = Column(Float, nullable=False)    # max(if_score, lstm_score)

    # Feature snapshot for audit / explainability
    feature_snapshot = Column(JSON, nullable=True)     # the 15-feature vector dict

    scored_at       = Column(DateTime, default=datetime.utcnow, nullable=False)
```

---

### Task 2: Create `backend/app/schemas/anomaly.py`

Pydantic request and response schemas for the anomaly scoring API:

```python
"""
app/schemas/anomaly.py
"""
from datetime import datetime
from typing import Dict, Any, List, Optional
from pydantic import BaseModel, Field


class AnomalyPredictRequest(BaseModel):
    user_id: str = Field(..., description="Unique user identifier")
    features: Dict[str, float] = Field(
        ...,
        description="Dictionary of 15 CERT-derived features in training order",
        example={
            "logon_count": 12.0, "logoff_count": 10.0, "after_hours_logons": 2.0,
            "file_copy_count": 5.0, "file_delete_count": 0.0, "usb_connect_count": 1.0,
            "http_upload_bytes": 204800.0, "http_unique_domains": 8.0,
            "email_sent_count": 20.0, "email_recipients_avg": 3.5,
            "email_attachment_count": 2.0, "email_external_ratio": 0.1,
            "device_print_count": 0.0, "session_duration_hrs": 7.5,
            "activity_entropy": 1.8,
        },
    )
    # Optional: 10-step sliding window for LSTM
    sequence: Optional[List[Dict[str, float]]] = Field(
        None,
        description="Optional 10-step window for LSTM. Omit → lstm_score = 0.0"
    )


class AnomalyPredictResponse(BaseModel):
    user_id:    str
    if_score:   float = Field(..., ge=0.0, le=1.0)
    lstm_score: float = Field(..., ge=0.0, le=1.0)
    signal_a:   float = Field(..., ge=0.0, le=1.0, description="max(IF, LSTM)")
    risk_band:  str   = Field(..., description="LOW | MEDIUM | HIGH | CRITICAL")
    scored_at:  datetime

    class Config:
        from_attributes = True


class AnomalyScoreRecord(BaseModel):
    id:               int
    user_id:          str
    if_score:         float
    lstm_score:       float
    signal_a:         float
    feature_snapshot: Optional[Dict[str, Any]]
    scored_at:        datetime

    class Config:
        from_attributes = True
```

---

### Task 3: Alembic Migration 008 - `anomaly_scores`

Create `backend/alembic/versions/008_anomaly_scores.py`:

```python
"""
Migration 008: anomaly_scores table
"""
from alembic import op
import sqlalchemy as sa

revision    = "008"
down_revision = "007"   # ← paste your actual 007 revision ID here
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "anomaly_scores",
        sa.Column("id",               sa.Integer(),  nullable=False),
        sa.Column("user_id",          sa.String(),   nullable=False),
        sa.Column("if_score",         sa.Float(),    nullable=False),
        sa.Column("lstm_score",       sa.Float(),    nullable=False),
        sa.Column("signal_a",         sa.Float(),    nullable=False),
        sa.Column("feature_snapshot", sa.JSON(),     nullable=True),
        sa.Column("scored_at",        sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_anomaly_scores_user_id",   "anomaly_scores", ["user_id"])
    op.create_index("ix_anomaly_scores_scored_at", "anomaly_scores", ["scored_at"])


def downgrade() -> None:
    op.drop_index("ix_anomaly_scores_scored_at", table_name="anomaly_scores")
    op.drop_index("ix_anomaly_scores_user_id",   table_name="anomaly_scores")
    op.drop_table("anomaly_scores")
```

Apply it:
```powershell
cd backend
alembic upgrade head
# Expected: Running upgrade 007 -> 008, anomaly_scores table
```

---

### Task 4: Implement `backend/app/api/v1/endpoints/anomaly.py`

Three endpoints - live predict, latest score, and historical timeline:

```python
"""
app/api/v1/endpoints/anomaly.py
M3 Anomaly Scoring Endpoints
"""
import logging
from datetime import datetime
from typing import List

import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.anomaly import AnomalyScore
from app.schemas.anomaly import (
    AnomalyPredictRequest, AnomalyPredictResponse, AnomalyScoreRecord
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/anomaly", tags=["Anomaly Scoring - M3"])

# Risk band thresholds
RISK_BANDS = [
    (0.75, "CRITICAL"),
    (0.55, "HIGH"),
    (0.35, "MEDIUM"),
    (0.0,  "LOW"),
]

FEATURE_ORDER = [
    "logon_count", "logoff_count", "after_hours_logons",
    "file_copy_count", "file_delete_count", "usb_connect_count",
    "http_upload_bytes", "http_unique_domains",
    "email_sent_count", "email_recipients_avg", "email_attachment_count",
    "email_external_ratio", "device_print_count",
    "session_duration_hrs", "activity_entropy",
]


def _to_risk_band(score: float) -> str:
    for threshold, band in RISK_BANDS:
        if score >= threshold:
            return band
    return "LOW"


@router.post("/predict", response_model=AnomalyPredictResponse)
def predict_anomaly(
    payload: AnomalyPredictRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> AnomalyPredictResponse:
    """
    POST /api/v1/anomaly/predict

    Calls IsolationForest + (optionally) LSTM, fuses into Signal A,
    persists to anomaly_scores table, returns risk band.
    """
    # ── IsolationForest ────────────────────────────────────────────────────
    if_service = getattr(request.app.state, "if_service", None)
    if if_service is None:
        raise HTTPException(503, "IsolationForest service not loaded.")

    missing = [k for k in FEATURE_ORDER if k not in payload.features]
    if missing:
        raise HTTPException(422, f"Missing features: {missing}")

    feature_dict = {k: payload.features[k] for k in FEATURE_ORDER}
    if_score = float(if_service.predict(feature_dict))

    # ── LSTM (optional) ───────────────────────────────────────────────────
    lstm_score = 0.0
    if payload.sequence is not None:
        lstm_service = getattr(request.app.state, "lstm_service", None)
        if lstm_service is None:
            raise HTTPException(503, "LSTM service not loaded.")
        result = lstm_service.predict_sequence(payload.sequence)
        # predict_sequence returns a dict with "anomaly_score" key (Day 4 format)
        lstm_score = float(result["anomaly_score"])

    # ── Signal A fusion ───────────────────────────────────────────────────
    signal_a  = max(if_score, lstm_score)
    risk_band = _to_risk_band(signal_a)
    scored_at = datetime.utcnow()

    # ── Persist ───────────────────────────────────────────────────────────
    record = AnomalyScore(
        user_id=payload.user_id,
        if_score=if_score,
        lstm_score=lstm_score,
        signal_a=signal_a,
        feature_snapshot=payload.features,
        scored_at=scored_at,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info("Anomaly scored: user=%s signal_a=%.4f band=%s",
                payload.user_id, signal_a, risk_band)

    return AnomalyPredictResponse(
        user_id=payload.user_id,
        if_score=if_score,
        lstm_score=lstm_score,
        signal_a=signal_a,
        risk_band=risk_band,
        scored_at=scored_at,
    )


@router.get("/scores/{user_id}", response_model=AnomalyScoreRecord)
def get_latest_score(user_id: str, db: Session = Depends(get_db)):
    """GET /api/v1/anomaly/scores/{user_id} - most recent anomaly record."""
    record = (
        db.query(AnomalyScore)
        .filter(AnomalyScore.user_id == user_id)
        .order_by(AnomalyScore.scored_at.desc())
        .first()
    )
    if not record:
        raise HTTPException(404, f"No scores found for user '{user_id}'")
    return record


@router.get("/scores/{user_id}/timeline", response_model=List[AnomalyScoreRecord])
def get_score_timeline(
    user_id: str, limit: int = 100, db: Session = Depends(get_db)
):
    """GET /api/v1/anomaly/scores/{user_id}/timeline - historical time series."""
    return (
        db.query(AnomalyScore)
        .filter(AnomalyScore.user_id == user_id)
        .order_by(AnomalyScore.scored_at.desc())
        .limit(limit)
        .all()
    )
```

---

### Task 5: Moueed Verification

```powershell
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

Test with curl:
```bash
curl -X POST http://localhost:8000/api/v1/anomaly/predict \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "TEST_USER_M",
    "features": {
      "logon_count": 12.0, "logoff_count": 10.0, "after_hours_logons": 5.0,
      "file_copy_count": 20.0, "file_delete_count": 3.0, "usb_connect_count": 2.0,
      "http_upload_bytes": 512000.0, "http_unique_domains": 15.0,
      "email_sent_count": 40.0, "email_recipients_avg": 8.0,
      "email_attachment_count": 6.0, "email_external_ratio": 0.4,
      "device_print_count": 2.0, "session_duration_hrs": 11.5,
      "activity_entropy": 2.8
    }
  }'
```

Expected response:
```json
{
  "user_id": "TEST_USER_M",
  "if_score": 0.72,
  "lstm_score": 0.0,
  "signal_a": 0.72,
  "risk_band": "HIGH",
  "scored_at": "2026-09-17T..."
}
```

Verify DB row:
```bash
curl http://localhost:8000/api/v1/anomaly/scores/TEST_USER_M
curl http://localhost:8000/api/v1/anomaly/scores/TEST_USER_M/timeline
```

---

## 👤 Kashif's Tasks (M2 Baseline REST API + Scheduler)

### Prerequisites Check
- `baseline_service.py` from Day 4 implemented with `get_baseline()`, `reset_baseline()`, `recompute_baseline()` ✅
- Migration 006 (`user_baselines`) at head ✅

---

### Task 1: Implement Baseline Endpoints (`backend/app/api/v1/endpoints/baseline.py`)

```python
"""
app/api/v1/endpoints/baseline.py
M2 Baseline Management Endpoints
"""
import logging
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.baseline_service import BaselineService

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/baseline", tags=["Baseline - M2"])


class BaselineOut(BaseModel):
    user_id:             str
    baseline_dimensions: Dict[str, Any]
    days_of_data:        int
    cold_start:          bool   # True if < 3 days (Signal B down-weighted by 0.5)


class BaselineResetOut(BaseModel):
    user_id: str
    message: str


@router.get("/{user_id}", response_model=BaselineOut)
def get_baseline(user_id: str, db: Session = Depends(get_db)):
    """
    GET /api/v1/baseline/{user_id}
    Returns stored baseline dimensions (μ, σ per feature) and cold-start flag.
    """
    svc = BaselineService(db)
    baseline = svc.get_baseline(user_id)
    if baseline is None:
        raise HTTPException(
            status_code=404,
            detail=f"No baseline for '{user_id}'. Run /recompute first.",
        )
    days = baseline.get("days_of_data", 0)
    return BaselineOut(
        user_id=user_id,
        baseline_dimensions=baseline.get("dimensions", {}),
        days_of_data=days,
        cold_start=(days < 3),
    )


@router.post("/{user_id}/reset", response_model=BaselineResetOut)
def reset_baseline(user_id: str, db: Session = Depends(get_db)):
    """
    POST /api/v1/baseline/{user_id}/reset
    Clears baseline - use when user changes role or department.
    Next nightly job or /recompute will rebuild it.
    """
    svc = BaselineService(db)
    svc.reset_baseline(user_id)
    logger.info("Baseline reset for user %s", user_id)
    return BaselineResetOut(
        user_id=user_id,
        message=f"Baseline cleared for '{user_id}'. Recompute next nightly run.",
    )


@router.post("/{user_id}/recompute", response_model=BaselineOut)
def recompute_baseline(user_id: str, db: Session = Depends(get_db)):
    """
    POST /api/v1/baseline/{user_id}/recompute
    On-demand 14-day rolling recompute (normally runs nightly via scheduler).
    """
    svc = BaselineService(db)
    baseline = svc.recompute_baseline(user_id)
    days = baseline.get("days_of_data", 0)
    return BaselineOut(
        user_id=user_id,
        baseline_dimensions=baseline.get("dimensions", {}),
        days_of_data=days,
        cold_start=(days < 3),
    )
```

---

### Task 2: Create `backend/app/services/scheduler.py`

APScheduler nightly baseline recomputation job. Runs at `00:00 UTC` every night:

```python
"""
app/services/scheduler.py
APScheduler nightly baseline recomputation.

Integration in main.py:
    from app.services.scheduler import start_scheduler, stop_scheduler

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.if_service  = IsolationForestService.get_instance()
        app.state.lstm_service = LSTMService.get_instance()
        scheduler = start_scheduler(app)     # ← ADD
        yield
        stop_scheduler(scheduler)           # ← ADD
"""
import logging
from datetime import datetime

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI

from app.core.database import SessionLocal
from app.services.baseline_service import BaselineService

logger = logging.getLogger(__name__)


def _nightly_baseline_recompute() -> None:
    """Recompute 14-day rolling baselines for all users active in last 30 days."""
    logger.info("[Scheduler] Nightly baseline job started at %s", datetime.utcnow())
    db = SessionLocal()
    try:
        from sqlalchemy import text
        rows = db.execute(
            text("""
                SELECT DISTINCT user_id FROM normalized_events
                WHERE event_time >= NOW() - INTERVAL '30 days'
            """)
        ).fetchall()
        user_ids = [r[0] for r in rows]
        logger.info("[Scheduler] Recomputing for %d users", len(user_ids))

        svc = BaselineService(db)
        ok, fail = 0, 0
        for uid in user_ids:
            try:
                svc.recompute_baseline(uid)
                ok += 1
            except Exception as exc:
                logger.error("[Scheduler] Failed for user %s: %s", uid, exc)
                fail += 1
        logger.info("[Scheduler] Done - ok=%d fail=%d", ok, fail)
    finally:
        db.close()


def start_scheduler(app: FastAPI) -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone="UTC")
    scheduler.add_job(
        _nightly_baseline_recompute,
        trigger="cron",
        hour=0, minute=0,
        id="nightly_baseline_recompute",
        replace_existing=True,
    )
    scheduler.start()
    app.state.scheduler = scheduler
    logger.info(
        "[Scheduler] APScheduler started. Next run: %s",
        scheduler.get_job("nightly_baseline_recompute").next_run_time,
    )
    return scheduler


def stop_scheduler(scheduler: BackgroundScheduler) -> None:
    if scheduler and scheduler.running:
        scheduler.shutdown(wait=False)
        logger.info("[Scheduler] Shut down.")
```

Install dependency:
```powershell
pip install apscheduler
```

---

### Task 3: Ingestion CSV Upload (`backend/app/api/v1/endpoints/ingestion.py`)

```python
"""
app/api/v1/endpoints/ingestion.py  (replace existing stub)
POST /ingestion/upload - multipart CSV fallback for CERT datasets
GET  /ingestion/status - health check
"""
import csv, io, logging
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.core.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/ingestion", tags=["Ingestion - M1"])

KNOWN_CERT_TYPES = {"logon", "file", "http", "device", "email"}


class UploadResult(BaseModel):
    filename:       str
    detected_type:  str
    rows_parsed:    int
    rows_inserted:  int
    rows_skipped:   int
    message:        str


@router.post("/upload", response_model=UploadResult)
async def upload_csv(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload CERT v4.2 CSV → auto-detect type → insert into normalized_events."""
    content = await file.read()
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(413, "File exceeds 50 MB limit.")

    try:
        text_content = content.decode("utf-8")
    except UnicodeDecodeError:
        text_content = content.decode("latin-1")

    reader = csv.DictReader(io.StringIO(text_content))
    detected_type = _detect_cert_type(reader.fieldnames or [], file.filename or "")
    if detected_type == "unknown":
        raise HTTPException(422, f"Cannot detect CERT log type from columns.")

    parsed, inserted, skipped = 0, 0, 0
    for row in reader:
        parsed += 1
        try:
            db.execute(
                text("""
                    INSERT INTO normalized_events (source_type, user_id, pc_id, raw_data, event_time)
                    VALUES (:source_type, :user_id, :pc_id, :raw_data, NOW())
                """),
                {
                    "source_type": detected_type,
                    "user_id": row.get("user", row.get("User", "unknown")),
                    "pc_id":   row.get("pc",   row.get("PC",   None)),
                    "raw_data": str(row),
                },
            )
            inserted += 1
        except Exception as exc:
            logger.warning("Skipped row %d: %s", parsed, exc)
            skipped += 1

    db.commit()
    return UploadResult(
        filename=file.filename or "unknown",
        detected_type=detected_type,
        rows_parsed=parsed, rows_inserted=inserted, rows_skipped=skipped,
        message=f"Imported {inserted} '{detected_type}' events. {skipped} skipped.",
    )


@router.get("/status")
def ingestion_status(db: Session = Depends(get_db)):
    """GET /ingestion/status - health check."""
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ok", "db_connected": True}
    except Exception:
        return {"status": "degraded", "db_connected": False}


def _detect_cert_type(fieldnames: list, filename: str) -> str:
    fname = filename.lower()
    for t in KNOWN_CERT_TYPES:
        if t in fname:
            return t
    cols = [c.lower() for c in fieldnames]
    if "to" in cols and "cc" in cols and "bcc" in cols:
        return "email"
    if "url" in cols:
        return "http"
    if "filename" in cols or "to_removable_media" in cols:
        return "file"
    return "unknown"
```

---

## 👤 Hamza's Tasks (M6 - Multi-Channel Alert Dispatcher)

### Prerequisites Check
- Migration 007 (`incident_cases`) at head ✅
- `incident_service.py` working ✅

---

### Task 1: Create `backend/app/models/alert.py`

```python
"""
app/models/alert.py
Alert + AlertChannelLog models.
"""
import enum
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, Text, Enum as SAEnum, ForeignKey, Boolean
from sqlalchemy.orm import relationship
from app.core.database import Base


class AlertStatus(str, enum.Enum):
    pending = "pending"
    sent    = "sent"
    failed  = "failed"


class AlertChannel(str, enum.Enum):
    email     = "email"
    slack     = "slack"
    dashboard = "dashboard"


class Alert(Base):
    __tablename__ = "alerts"

    id          = Column(Integer, primary_key=True, index=True)
    user_id     = Column(String, nullable=False, index=True)
    incident_id = Column(Integer, nullable=True)

    signal_a    = Column(Float, nullable=False)
    risk_band   = Column(String, nullable=False)        # LOW / MEDIUM / HIGH / CRITICAL
    message     = Column(Text, nullable=True)
    status      = Column(SAEnum(AlertStatus), default=AlertStatus.pending, nullable=False)
    created_at  = Column(DateTime, default=datetime.utcnow, nullable=False)
    resolved_at = Column(DateTime, nullable=True)

    channel_logs = relationship("AlertChannelLog", back_populates="alert",
                                cascade="all, delete-orphan")


class AlertChannelLog(Base):
    __tablename__ = "alert_channel_log"

    id            = Column(Integer, primary_key=True, index=True)
    alert_id      = Column(Integer, ForeignKey("alerts.id"), nullable=False, index=True)
    channel       = Column(SAEnum(AlertChannel), nullable=False)
    recipient     = Column(String, nullable=True)
    success       = Column(Boolean, default=False, nullable=False)
    error_message = Column(Text, nullable=True)
    attempted_at  = Column(DateTime, default=datetime.utcnow, nullable=False)

    alert = relationship("Alert", back_populates="channel_logs")
```

---

### Task 2: Alembic Migration 009 - `alerts` + `alert_channel_log`

Create `backend/alembic/versions/009_alerts.py`:

```python
"""
Migration 009: alerts + alert_channel_log tables
"""
from alembic import op
import sqlalchemy as sa

revision    = "009"
down_revision = "008"    # ← 008 is set correctly
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "alerts",
        sa.Column("id",          sa.Integer(), nullable=False),
        sa.Column("user_id",     sa.String(),  nullable=False),
        sa.Column("incident_id", sa.Integer(), nullable=True),
        sa.Column("signal_a",    sa.Float(),   nullable=False),
        sa.Column("risk_band",   sa.String(),  nullable=False),
        sa.Column("message",     sa.Text(),    nullable=True),
        sa.Column("status",      sa.Enum("pending","sent","failed", name="alertstatus"),
                  nullable=False, server_default="pending"),
        sa.Column("created_at",  sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.Column("resolved_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alerts_user_id", "alerts", ["user_id"])

    op.create_table(
        "alert_channel_log",
        sa.Column("id",            sa.Integer(), nullable=False),
        sa.Column("alert_id",      sa.Integer(), nullable=False),
        sa.Column("channel",       sa.Enum("email","slack","dashboard", name="alertchannel"),
                  nullable=False),
        sa.Column("recipient",     sa.String(),  nullable=True),
        sa.Column("success",       sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("error_message", sa.Text(),    nullable=True),
        sa.Column("attempted_at",  sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.ForeignKeyConstraint(["alert_id"], ["alerts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alert_channel_log_alert_id", "alert_channel_log", ["alert_id"])


def downgrade() -> None:
    op.drop_table("alert_channel_log")
    op.drop_table("alerts")
    op.execute("DROP TYPE IF EXISTS alertstatus")
    op.execute("DROP TYPE IF EXISTS alertchannel")
```

Apply both migrations:
```powershell
cd backend
alembic upgrade head
# Running upgrade 007 -> 008, anomaly_scores table
# Running upgrade 008 -> 009, alerts + alert_channel_log tables
alembic current  # → 009 (head)
```

---

### Task 3: Create `backend/app/services/alert_dispatcher.py`

Multi-channel dispatcher routing by risk band. Email uses SMTP with HTML template. Slack uses incoming webhook:

```python
"""
app/services/alert_dispatcher.py
AlertDispatcher - Email (SMTP HTML) + Slack webhook routing.

.env variables required:
    ALERT_EMAIL_SMTP_HOST       smtp.gmail.com
    ALERT_EMAIL_SMTP_PORT       587
    ALERT_EMAIL_USERNAME        your-soc@gmail.com
    ALERT_EMAIL_PASSWORD        gmail-app-password
    ALERT_EMAIL_DEFAULT_TO      analyst@example.com
    ALERT_SLACK_WEBHOOK_URL     https://hooks.slack.com/services/...
    ALERT_SLACK_DEFAULT_CHANNEL #soc-alerts
"""
import logging, os, smtplib
from datetime import datetime
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Optional

import requests
from sqlalchemy.orm import Session

from app.models.alert import Alert, AlertChannelLog, AlertChannel, AlertStatus

logger = logging.getLogger(__name__)

RISK_BANDS = [
    (0.75, "CRITICAL"),
    (0.55, "HIGH"),
    (0.35, "MEDIUM"),
    (0.0,  "LOW"),
]
BAND_COLORS = {
    "CRITICAL": "#c0392b", "HIGH": "#e67e22",
    "MEDIUM":   "#f39c12", "LOW":  "#27ae60",
}

EMAIL_TEMPLATE = """
<html><body style="font-family:Arial,sans-serif;background:#f4f4f4;padding:24px">
<div style="max-width:600px;margin:auto;background:#fff;border-radius:8px;
     box-shadow:0 2px 8px rgba(0,0,0,.1)">
  <div style="background:{color};padding:24px 32px">
    <h1 style="color:#fff;margin:0">⚠ BTI Insider Threat Alert</h1>
  </div>
  <div style="padding:32px">
    <p style="font-size:16px;color:#333">
      A <strong style="color:{color}">{risk_band}</strong> anomaly was detected.
    </p>
    <table style="width:100%;border-collapse:collapse">
      <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold;background:#f9f9f9">User ID</td>
          <td style="padding:8px;border:1px solid #ddd">{user_id}</td></tr>
      <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold;background:#f9f9f9">Signal A</td>
          <td style="padding:8px;border:1px solid #ddd">{signal_a:.4f}</td></tr>
      <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold;background:#f9f9f9">Risk Band</td>
          <td style="padding:8px;border:1px solid #ddd;color:{color};font-weight:bold">{risk_band}</td></tr>
      <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold;background:#f9f9f9">Alert ID</td>
          <td style="padding:8px;border:1px solid #ddd">{alert_id}</td></tr>
      <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold;background:#f9f9f9">Detected</td>
          <td style="padding:8px;border:1px solid #ddd">{timestamp}</td></tr>
    </table>
    <p style="color:#666;font-size:13px;margin-top:24px">
      Review the BTI dashboard for forensic timeline. This alert was auto-generated.
    </p>
  </div>
</div>
</body></html>
"""


class AlertDispatcher:
    def __init__(self, db: Session) -> None:
        self.db            = db
        self.smtp_host     = os.getenv("ALERT_EMAIL_SMTP_HOST", "smtp.gmail.com")
        self.smtp_port     = int(os.getenv("ALERT_EMAIL_SMTP_PORT", "587"))
        self.smtp_user     = os.getenv("ALERT_EMAIL_USERNAME", "")
        self.smtp_pass     = os.getenv("ALERT_EMAIL_PASSWORD", "")
        self.default_to    = os.getenv("ALERT_EMAIL_DEFAULT_TO", "soc@example.com")
        self.slack_webhook = os.getenv("ALERT_SLACK_WEBHOOK_URL", "")
        self.slack_channel = os.getenv("ALERT_SLACK_DEFAULT_CHANNEL", "#soc-alerts")

    def _band(self, score: float) -> str:
        for t, b in RISK_BANDS:
            if score >= t:
                return b
        return "LOW"

    def dispatch(
        self,
        user_id: str,
        signal_a: float,
        incident_id: Optional[int] = None,
        email_override: Optional[str] = None,
        slack_override: Optional[str] = None,
    ):
        risk_band = self._band(signal_a)

        # Create master alert record
        alert = Alert(
            user_id=user_id, incident_id=incident_id,
            signal_a=signal_a, risk_band=risk_band,
            message=f"[BTI] {risk_band} anomaly: user={user_id} signal_a={signal_a:.4f}",
            status=AlertStatus.pending, created_at=datetime.utcnow(),
        )
        self.db.add(alert)
        self.db.flush()   # get alert.id

        logs = []
        if risk_band in ("CRITICAL", "HIGH"):
            logs.append(self._email(alert, email_override or self.default_to, signal_a, risk_band))
            logs.append(self._slack(alert, slack_override or self.slack_channel, signal_a, risk_band))
        elif risk_band == "MEDIUM":
            logs.append(self._slack(alert, slack_override or self.slack_channel, signal_a, risk_band))
        else:
            logs.append(self._dashboard(alert))

        succeeded = sum(1 for l in logs if l.success)
        alert.status = AlertStatus.sent if succeeded else AlertStatus.failed
        self.db.commit()
        return alert, logs

    def _email(self, alert: Alert, to: str, signal_a: float, band: str) -> AlertChannelLog:
        log = AlertChannelLog(
            alert_id=alert.id, channel=AlertChannel.email,
            recipient=to, attempted_at=datetime.utcnow()
        )
        color = BAND_COLORS.get(band, "#333")
        html = EMAIL_TEMPLATE.format(
            user_id=alert.user_id, signal_a=signal_a, risk_band=band,
            alert_id=alert.id, color=color,
            timestamp=datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC"),
        )
        try:
            msg = MIMEMultipart("alternative")
            msg["Subject"] = f"[BTI] {band} Alert - User {alert.user_id}"
            msg["From"] = self.smtp_user
            msg["To"]   = to
            msg.attach(MIMEText(html, "html"))
            with smtplib.SMTP(self.smtp_host, self.smtp_port, timeout=10) as s:
                s.ehlo(); s.starttls()
                if self.smtp_user: s.login(self.smtp_user, self.smtp_pass)
                s.sendmail(self.smtp_user, to, msg.as_string())
            log.success = True
        except Exception as exc:
            log.success = False; log.error_message = str(exc)
            logger.error("Email failed alert=%d: %s", alert.id, exc)
        self.db.add(log)
        return log

    def _slack(self, alert: Alert, channel: str, signal_a: float, band: str) -> AlertChannelLog:
        log = AlertChannelLog(
            alert_id=alert.id, channel=AlertChannel.slack,
            recipient=channel, attempted_at=datetime.utcnow()
        )
        try:
            if not self.slack_webhook:
                raise ValueError("ALERT_SLACK_WEBHOOK_URL not set in .env")
            resp = requests.post(self.slack_webhook, json={
                "channel": channel,
                "attachments": [{
                    "color": BAND_COLORS.get(band, "#333"),
                    "title": f":warning: BTI {band} Alert",
                    "fields": [
                        {"title": "User",      "value": alert.user_id,          "short": True},
                        {"title": "Signal A",  "value": f"{signal_a:.4f}",      "short": True},
                        {"title": "Risk Band", "value": band,                   "short": True},
                        {"title": "Alert ID",  "value": str(alert.id),          "short": True},
                    ],
                    "footer": "BTI Insider Threat Detection Platform",
                }],
            }, timeout=10)
            resp.raise_for_status()
            log.success = True
        except Exception as exc:
            log.success = False; log.error_message = str(exc)
            logger.error("Slack failed alert=%d: %s", alert.id, exc)
        self.db.add(log)
        return log

    def _dashboard(self, alert: Alert) -> AlertChannelLog:
        log = AlertChannelLog(
            alert_id=alert.id, channel=AlertChannel.dashboard,
            recipient="dashboard", success=True, attempted_at=datetime.utcnow()
        )
        self.db.add(log)
        return log
```

Install dependency:
```powershell
pip install requests
```

---

### Task 4: Implement `backend/app/api/v1/endpoints/alerts.py`

```python
"""
app/api/v1/endpoints/alerts.py
M6 Alert Dispatch & Listing
"""
import logging
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.alert import Alert
from app.services.alert_dispatcher import AlertDispatcher

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/alerts", tags=["Alerts - M6"])


class DispatchRequest(BaseModel):
    user_id:        str
    signal_a:       float
    incident_id:    Optional[int]  = None
    email_recipient: Optional[str] = None
    slack_channel:  Optional[str]  = None


class AlertOut(BaseModel):
    id:          int
    user_id:     str
    signal_a:    float
    risk_band:   str
    status:      str
    created_at:  str

    class Config:
        from_attributes = True


@router.post("/dispatch")
def dispatch_alert(payload: DispatchRequest, db: Session = Depends(get_db)):
    """
    POST /api/v1/alerts/dispatch
    Evaluates signal_a → risk band → fires Email/Slack/Dashboard accordingly.
    Records every attempt in alert_channel_log.
    """
    dispatcher = AlertDispatcher(db)
    alert, logs = dispatcher.dispatch(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        incident_id=payload.incident_id,
        email_override=payload.email_recipient,
        slack_override=payload.slack_channel,
    )
    succeeded = sum(1 for l in logs if l.success)
    return {
        "alert_id": alert.id,
        "user_id": alert.user_id,
        "risk_band": alert.risk_band,
        "status": alert.status,
        "channels_attempted": len(logs),
        "channels_succeeded": succeeded,
    }


@router.get("/")
def list_alerts(
    user_id:   Optional[str] = Query(None),
    risk_band: Optional[str] = Query(None),
    limit:     int           = Query(50, le=200),
    offset:    int           = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    """GET /api/v1/alerts/ - paginated alert list for SOC triage dashboard."""
    q = db.query(Alert)
    if user_id:   q = q.filter(Alert.user_id == user_id)
    if risk_band: q = q.filter(Alert.risk_band == risk_band.upper())
    return q.order_by(Alert.created_at.desc()).offset(offset).limit(limit).all()


@router.get("/{alert_id}")
def get_alert(alert_id: int, db: Session = Depends(get_db)):
    """GET /api/v1/alerts/{id} - single alert record."""
    a = db.query(Alert).filter(Alert.id == alert_id).first()
    if not a:
        raise HTTPException(404, f"Alert {alert_id} not found")
    return a
```

---

### Task 5: Add .env Variables

Add to `backend/.env`:
```env
# Email (SMTP)
ALERT_EMAIL_SMTP_HOST=smtp.gmail.com
ALERT_EMAIL_SMTP_PORT=587
ALERT_EMAIL_USERNAME=your-soc@gmail.com
ALERT_EMAIL_PASSWORD=your-app-password
ALERT_EMAIL_DEFAULT_TO=analyst@example.com

# Slack
ALERT_SLACK_WEBHOOK_URL=https://hooks.slack.com/services/XXXX/YYYY/ZZZZ
ALERT_SLACK_DEFAULT_CHANNEL=#soc-alerts
```

> **Gmail App Password:** Google Account → Security → 2-Step Verification → App Passwords → Generate.

Test dispatch:
```bash
curl -X POST http://localhost:8000/api/v1/alerts/dispatch \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "TEST_USER_H",
    "signal_a": 0.87,
    "email_recipient": "your-email@gmail.com"
  }'
```

List alerts:
```bash
curl http://localhost:8000/api/v1/alerts/?user_id=TEST_USER_H
```

---

## ⚙️ Shared: Update `main.py` - Add Scheduler

Open `backend/app/main.py` and patch the lifespan:

```python
# Add import at top
from app.services.scheduler import start_scheduler, stop_scheduler

# Modify lifespan:
@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- Startup (existing) ---
    app.state.if_service  = IsolationForestService.get_instance()
    app.state.lstm_service = LSTMService.get_instance()

    # --- NEW: Scheduler ---
    scheduler = start_scheduler(app)

    yield

    # --- Shutdown ---
    stop_scheduler(scheduler)
```

Expected startup log after this change:
```
✅ ML Services initialized successfully in app.state.
[Scheduler] APScheduler started. Next run: 2026-09-18 00:00:00+00:00
```

---

## 🏁 Day 5 Verification & Deliverables Checklist

| Track | Task | Acceptance Criteria |
|---|---|---|
| **M** | Migration 008 | `anomaly_scores` table created in PostgreSQL |
| **M** | `POST /anomaly/predict` | Returns `signal_a` in [0,1] + `risk_band` label |
| **M** | DB persistence | Row visible in `anomaly_scores` after predict call |
| **M** | `GET /anomaly/scores/{id}/timeline` | Returns JSON array of historical scores |
| **K** | `GET /baseline/{user_id}` | Returns `baseline_dimensions` dict + `cold_start` flag |
| **K** | `POST /baseline/{user_id}/reset` | Clears baseline, returns confirmation message |
| **K** | APScheduler | Server log shows scheduler start + next run time |
| **K** | `POST /ingestion/upload` | Accepts CERT CSV, returns `rows_inserted` count |
| **H** | Migration 009 | `alerts` + `alert_channel_log` tables created |
| **H** | `POST /alerts/dispatch` (CRITICAL) | Email received + Slack message posted |
| **H** | `POST /alerts/dispatch` (MEDIUM) | Slack only - no email |
| **H** | `alert_channel_log` rows | Success/failure flag recorded per channel |
