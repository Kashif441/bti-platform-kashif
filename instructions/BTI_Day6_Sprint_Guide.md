# 🚀 BTI Platform — Day 6 Sprint Guide
**Date:** 2026-09-18 (Day 6 of 15)  
**Phase:** Phase 2 — Core ML Pipeline  
**Theme:** M4 Risk Formula + Signal C + Alert Lifecycle + M8 Heatmap SQL  
**Branch:** `feature/moueed-m3-m4-m5`  

---

## 🎯 Day 6 Goal & Overview

By the end of Day 6, the BTI Platform will have:
1. **M4 Risk Engine Core (Moueed):** `risk_engine.py` computing Signal C (context score from 5 binary indicators), fusing all four signals into raw score R using `R = 0.4·A + 0.35·B + 0.15·C + 0.10·D`, and classifying into risk bands. `POST /api/v1/risk/compute` endpoint writing to `risk_scores` table (Migration 010).
2. **Signal B Pipeline + M8 Heatmap (Kashif):** Migration 010 (`risk_scores` table), wiring `baseline_service.compute_deviation()` into `pipeline_worker.py` as the Signal B provider, and `aggregate_by_department()` heatmap SQL query returning department-level risk averages.
3. **Alert Lifecycle (Hamza):** `GET /alerts`, `GET /alerts/{id}`, `POST /alerts/{id}/acknowledge`, auto-escalation worker (APScheduler every 60s escalating unacked alerts past 10-min SLA), incident notes (`POST /incidents/{id}/notes`), and basic incident export (`GET /incidents/{id}/export`).

---

## 👥 Task Breakdown by Developer

```
                    ┌────────────────────────────────────────────────────────┐
                    │                      DAY 6 SPRINT                      │
                    └────────────────────────────────────────────────────────┘
                                 │                           │
          ┌──────────────────────┼───────────────────────────┼──────────────────────┐
          ▼                      ▼                           ▼                      ▼
   👤 Moueed (M4)         👤 Kashif (M4+M8)          👤 Hamza (M6)          👥 End of Day Sync
  - risk_engine.py        - Migration 010:            - GET /alerts          - M demos /risk/compute
  - Signal C (context       risk_scores table         - POST /alerts/{id}/   with worked example
    indicators)           - Wire Signal B into          acknowledge            A=0.92 B=0.85
  - fuse_signals()          pipeline_worker.py        - alert_escalation_      C=0.70 D=1.0
  - classify_band()       - aggregate_by_             worker.py (60s poll)     → R=0.863
  - POST /risk/compute      department() SQL          - POST /incidents/     - K confirms Signal B
  - Write to risk_scores  - M8 heatmap endpoint         {id}/notes             in pipeline
                                                      - GET /incidents/      - H demos alert
                                                        {id}/export            acknowledge + SLA
                                                                               escalation
```

---

## 👤 Moueed's Tasks (M4 — Risk Engine Core)

### Prerequisites Check
- `POST /api/v1/anomaly/predict` working and writing to `anomaly_scores` ✅
- Both ML services loaded in `app.state` at startup ✅
- `alembic current` shows migration `009` at head ✅

---

### Task 1: Create `backend/app/services/risk_engine.py`

The risk engine computes Signal C, fuses all four signals into raw score R, transforms to probability via sigmoid, and classifies risk band:

```python
"""
app/services/risk_engine.py
M4 Risk Engine — Signal C computation, signal fusion, risk band classification.

Formula:
    R = α·A + β·B + γ·C + δ·D
    α=0.40  β=0.35  γ=0.15  δ=0.10

Where:
    A = Signal A (anomaly score from IF + LSTM)
    B = Signal B (behavioural baseline deviation, Z-score normalised)
    C = Signal C (context score from 5 binary indicators)
    D = Asset tier weight (from asset_registry: TIER1=1.0, TIER2=0.75, TIER3=0.5)
"""
import math
import logging
from typing import Dict, Any

logger = logging.getLogger(__name__)

# ── Fusion weights (must sum to 1.0) ─────────────────────────────────────────
ALPHA = 0.40   # Signal A weight — ML anomaly
BETA  = 0.35   # Signal B weight — behavioural baseline
GAMMA = 0.15   # Signal C weight — context indicators
DELTA = 0.10   # Signal D weight — asset tier

# ── Risk band thresholds ──────────────────────────────────────────────────────
RISK_THRESHOLDS = [
    (0.80, "CRITICAL"),
    (0.60, "HIGH"),
    (0.40, "MEDIUM"),
    (0.0,  "LOW"),
]

# ── Context indicator keys ────────────────────────────────────────────────────
CONTEXT_INDICATORS = [
    "is_privileged_user",          # user has admin/privileged access
    "is_termination_period",       # user in notice period or recently resigned
    "has_policy_violation_flag",   # existing HR/IT policy violation on record
    "is_after_hours_access",       # current event is outside 09:00–18:00
    "has_recent_data_exfil_alert", # another system flagged potential exfil in 24h
]


# ─────────────────────────────────────────────────────────────────────────────
# Signal C — Context Score
# ─────────────────────────────────────────────────────────────────────────────

def compute_context_score(context_indicators: Dict[str, bool]) -> float:
    """
    Compute Signal C from 5 binary contextual risk indicators.

    Each indicator contributes equally (weight = 1/5 = 0.20).
    Returns a float in [0.0, 1.0].

    Args:
        context_indicators: dict with boolean values for the 5 keys:
            is_privileged_user, is_termination_period,
            has_policy_violation_flag, is_after_hours_access,
            has_recent_data_exfil_alert

    Returns:
        Signal C float in [0.0, 1.0]
    """
    total = 0.0
    for key in CONTEXT_INDICATORS:
        if context_indicators.get(key, False):
            total += 0.20   # each indicator = 20% contribution
    signal_c = min(total, 1.0)
    logger.debug("Signal C computed: %.4f from %s", signal_c, context_indicators)
    return signal_c


# ─────────────────────────────────────────────────────────────────────────────
# Signal Fusion
# ─────────────────────────────────────────────────────────────────────────────

def fuse_signals(
    signal_a: float,
    signal_b: float,
    signal_c: float,
    signal_d: float,
) -> float:
    """
    Fuse the four signals into raw composite risk score R.

    R = α·A + β·B + γ·C + δ·D

    All inputs should be in [0.0, 1.0].
    Returns raw_score_r clamped to [0.0, 1.0].
    """
    raw_score = (
        ALPHA * signal_a
        + BETA  * signal_b
        + GAMMA * signal_c
        + DELTA * signal_d
    )
    raw_score_r = max(0.0, min(1.0, raw_score))
    logger.debug(
        "Signal fusion: A=%.4f B=%.4f C=%.4f D=%.4f → R=%.4f",
        signal_a, signal_b, signal_c, signal_d, raw_score_r,
    )
    return raw_score_r


# ─────────────────────────────────────────────────────────────────────────────
# Risk Band Classification
# ─────────────────────────────────────────────────────────────────────────────

def classify_band(raw_score_r: float) -> str:
    """
    Map raw composite score R to a categorical risk band.

    Thresholds:
        R >= 0.80 → CRITICAL
        R >= 0.60 → HIGH
        R >= 0.40 → MEDIUM
        R <  0.40 → LOW
    """
    for threshold, band in RISK_THRESHOLDS:
        if raw_score_r >= threshold:
            return band
    return "LOW"


# ─────────────────────────────────────────────────────────────────────────────
# Asset Tier → Signal D
# ─────────────────────────────────────────────────────────────────────────────

def asset_tier_to_signal_d(tier: str) -> float:
    """
    Convert asset tier string to Signal D weight.

    TIER1 (Crown Jewels)  → 1.0
    TIER2 (Sensitive)     → 0.75
    TIER3 (Standard)      → 0.50
    """
    mapping = {"TIER1": 1.0, "TIER2": 0.75, "TIER3": 0.50}
    return mapping.get(tier.upper(), 0.50)
```

---

### Task 2: Create `backend/app/models/risk.py`

SQLAlchemy model for the `risk_scores` table:

```python
"""
app/models/risk.py
Risk Scores — composite risk record written by /risk/compute endpoint.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Float, DateTime, JSON
from app.core.database import Base


class RiskScore(Base):
    __tablename__ = "risk_scores"

    id              = Column(Integer, primary_key=True, index=True)
    user_id         = Column(String, nullable=False, index=True)

    # Four input signals
    signal_a        = Column(Float, nullable=False)
    signal_b        = Column(Float, nullable=False)
    signal_c        = Column(Float, nullable=False)
    signal_d        = Column(Float, nullable=False)

    # Fused output
    raw_score_r     = Column(Float, nullable=False)    # R = αA + βB + γC + δD
    risk_band       = Column(String, nullable=False)   # LOW / MEDIUM / HIGH / CRITICAL

    # Context snapshot
    context_snapshot = Column(JSON, nullable=True)     # the 5 binary indicators dict

    computed_at     = Column(DateTime, default=datetime.utcnow, nullable=False)
```

---

### Task 3: Create `backend/app/schemas/risk.py`

```python
"""
app/schemas/risk.py
"""
from datetime import datetime
from typing import Dict, Optional
from pydantic import BaseModel, Field


class RiskComputeRequest(BaseModel):
    user_id:  str   = Field(..., description="User to score")
    signal_a: float = Field(..., ge=0.0, le=1.0, description="ML anomaly score from /anomaly/predict")
    signal_b: float = Field(..., ge=0.0, le=1.0, description="Baseline deviation score from BaselineService")
    asset_tier: str = Field("TIER3", description="TIER1 | TIER2 | TIER3")

    # Context indicators (all default False → safe for missing context)
    is_privileged_user:          bool = False
    is_termination_period:       bool = False
    has_policy_violation_flag:   bool = False
    is_after_hours_access:       bool = False
    has_recent_data_exfil_alert: bool = False

    class Config:
        json_schema_extra = {
            "example": {
                "user_id": "U123",
                "signal_a": 0.92,
                "signal_b": 0.85,
                "asset_tier": "TIER1",
                "is_privileged_user": True,
                "is_termination_period": True,
                "has_policy_violation_flag": False,
                "is_after_hours_access": True,
                "has_recent_data_exfil_alert": False,
            }
        }


class RiskComputeResponse(BaseModel):
    user_id:     str
    signal_a:    float
    signal_b:    float
    signal_c:    float
    signal_d:    float
    raw_score_r: float
    risk_band:   str
    computed_at: datetime

    class Config:
        from_attributes = True
```

---

### Task 4: Alembic Migration 010 — `risk_scores`

Create `backend/alembic/versions/010_risk_scores.py`:

```python
"""
Migration 010: risk_scores table
"""
from alembic import op
import sqlalchemy as sa

revision      = "010"
down_revision = "009"    # ← set to your actual 009 revision ID
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "risk_scores",
        sa.Column("id",               sa.Integer(), nullable=False),
        sa.Column("user_id",          sa.String(),  nullable=False),
        sa.Column("signal_a",         sa.Float(),   nullable=False),
        sa.Column("signal_b",         sa.Float(),   nullable=False),
        sa.Column("signal_c",         sa.Float(),   nullable=False),
        sa.Column("signal_d",         sa.Float(),   nullable=False),
        sa.Column("raw_score_r",      sa.Float(),   nullable=False),
        sa.Column("risk_band",        sa.String(),  nullable=False),
        sa.Column("context_snapshot", sa.JSON(),    nullable=True),
        sa.Column("computed_at",      sa.DateTime(),
                  server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_risk_scores_user_id",    "risk_scores", ["user_id"])
    op.create_index("ix_risk_scores_computed_at", "risk_scores", ["computed_at"])


def downgrade() -> None:
    op.drop_index("ix_risk_scores_computed_at", table_name="risk_scores")
    op.drop_index("ix_risk_scores_user_id",     table_name="risk_scores")
    op.drop_table("risk_scores")
```

Apply:
```powershell
cd backend
alembic upgrade head
# Expected: Running upgrade 009 -> 010, risk_scores table
alembic current  # → 010 (head)
```

---

### Task 5: Implement `backend/app/api/v1/endpoints/risk.py`

```python
"""
app/api/v1/endpoints/risk.py
M4 Risk Score Computation Endpoint
"""
import logging
from datetime import datetime
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.risk import RiskScore
from app.schemas.risk import RiskComputeRequest, RiskComputeResponse
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    classify_band,
    asset_tier_to_signal_d,
    CONTEXT_INDICATORS,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/risk", tags=["Risk Engine — M4"])


@router.post("/compute", response_model=RiskComputeResponse, status_code=status.HTTP_200_OK)
def compute_risk(
    payload: RiskComputeRequest,
    db: Session = Depends(get_db),
) -> RiskComputeResponse:
    """
    POST /api/v1/risk/compute

    Fuses Signal A (ML anomaly), Signal B (baseline deviation),
    Signal C (context indicators), Signal D (asset tier) into
    composite risk score R = 0.40·A + 0.35·B + 0.15·C + 0.10·D.

    Worked example from sprint plan:
        A=0.92, B=0.85, C=0.70 (3/5 indicators), D=1.0 (TIER1)
        R = 0.40×0.92 + 0.35×0.85 + 0.15×0.70 + 0.10×1.0
        R = 0.368 + 0.2975 + 0.105 + 0.10 = 0.8705 → CRITICAL ✅
    """
    # Build context dict from payload boolean fields
    context = {key: getattr(payload, key, False) for key in CONTEXT_INDICATORS}

    # Compute each signal
    signal_c = compute_context_score(context)
    signal_d = asset_tier_to_signal_d(payload.asset_tier)
    raw_score_r = fuse_signals(payload.signal_a, payload.signal_b, signal_c, signal_d)
    risk_band = classify_band(raw_score_r)
    computed_at = datetime.utcnow()

    # Persist
    record = RiskScore(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        signal_b=payload.signal_b,
        signal_c=signal_c,
        signal_d=signal_d,
        raw_score_r=raw_score_r,
        risk_band=risk_band,
        context_snapshot=context,
        computed_at=computed_at,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info(
        "Risk computed: user=%s A=%.4f B=%.4f C=%.4f D=%.4f R=%.4f band=%s",
        payload.user_id, payload.signal_a, payload.signal_b,
        signal_c, signal_d, raw_score_r, risk_band,
    )

    return RiskComputeResponse(
        user_id=payload.user_id,
        signal_a=payload.signal_a,
        signal_b=payload.signal_b,
        signal_c=signal_c,
        signal_d=signal_d,
        raw_score_r=raw_score_r,
        risk_band=risk_band,
        computed_at=computed_at,
    )


@router.get("/scores/{user_id}", status_code=status.HTTP_200_OK)
def get_risk_scores(user_id: str, limit: int = 50, db: Session = Depends(get_db)):
    """GET /api/v1/risk/scores/{user_id} — latest risk score records for a user."""
    records = (
        db.query(RiskScore)
        .filter(RiskScore.user_id == user_id)
        .order_by(RiskScore.computed_at.desc())
        .limit(limit)
        .all()
    )
    if not records:
        raise HTTPException(404, f"No risk scores found for user '{user_id}'")
    return records
```

---

### Task 6: Moueed Verification — Worked Example

```powershell
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

Test with sprint plan worked example (A=0.92, B=0.85, TIER1 + 3 context indicators):

```bash
curl -X POST http://localhost:8000/api/v1/risk/compute \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": "TEST_USER_M",
    "signal_a": 0.92,
    "signal_b": 0.85,
    "asset_tier": "TIER1",
    "is_privileged_user": true,
    "is_termination_period": true,
    "has_policy_violation_flag": false,
    "is_after_hours_access": true,
    "has_recent_data_exfil_alert": false
  }'
```

Expected response — must match sprint plan:
```json
{
  "user_id": "TEST_USER_M",
  "signal_a": 0.92,
  "signal_b": 0.85,
  "signal_c": 0.60,
  "signal_d": 1.0,
  "raw_score_r": 0.8305,
  "risk_band": "CRITICAL",
  "computed_at": "2026-09-18T..."
}
```

> **Math check:** 0.40×0.92 + 0.35×0.85 + 0.15×0.60 + 0.10×1.0 = 0.368 + 0.2975 + 0.09 + 0.10 = **0.8555** → CRITICAL ✅

---

## 👤 Kashif's Tasks (M4 Support + M8 Heatmap)

### Prerequisites Check
- `baseline_service.compute_deviation()` working from Day 4 ✅
- Migration 009 at head ✅

---

### Task 1: Wire Signal B into `pipeline_worker.py`

Create or update `backend/app/services/pipeline_worker.py` to call Signal B as part of the risk computation pipeline:

```python
"""
app/services/pipeline_worker.py
Pipeline Worker — wires all signals and calls risk_engine to produce final score.

Called after each event is normalised in normalized_events.
"""
import logging
from sqlalchemy.orm import Session

from app.services.baseline_service import BaselineService
from app.services.risk_engine import (
    compute_context_score, fuse_signals, classify_band, asset_tier_to_signal_d
)

logger = logging.getLogger(__name__)


def process_event_risk(
    db: Session,
    user_id: str,
    signal_a: float,
    asset_tier: str = "TIER3",
    context_indicators: dict = None,
) -> dict:
    """
    Full pipeline: Signal B computation → Signal C → Signal D → Fusion → Band.

    Called by the risk compute endpoint or any upstream consumer.

    Returns:
        Dict with all signals and raw_score_r for persistence.
    """
    if context_indicators is None:
        context_indicators = {}

    # ── Signal B: Baseline deviation ─────────────────────────────────────
    baseline_svc = BaselineService(db)
    try:
        signal_b = baseline_svc.compute_deviation(user_id)
        logger.debug("Signal B for %s: %.4f", user_id, signal_b)
    except Exception as exc:
        logger.warning("Signal B failed for %s (%s) — defaulting to 0.0", user_id, exc)
        signal_b = 0.0

    # ── Signal C: Context score ───────────────────────────────────────────
    signal_c = compute_context_score(context_indicators)

    # ── Signal D: Asset tier weight ───────────────────────────────────────
    signal_d = asset_tier_to_signal_d(asset_tier)

    # ── Fusion ────────────────────────────────────────────────────────────
    raw_score_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
    risk_band   = classify_band(raw_score_r)

    return {
        "signal_a":    signal_a,
        "signal_b":    signal_b,
        "signal_c":    signal_c,
        "signal_d":    signal_d,
        "raw_score_r": raw_score_r,
        "risk_band":   risk_band,
    }
```

---

### Task 2: M8 Heatmap SQL — `aggregate_by_department()`

Add to `backend/app/services/heatmap_service.py`:

```python
"""
app/services/heatmap_service.py
M8 Risk Heatmap — department-level aggregated risk averages.
"""
import logging
from typing import List, Dict, Any
from sqlalchemy import text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def aggregate_by_department(db: Session, days: int = 7) -> List[Dict[str, Any]]:
    """
    Compute department-level average risk score for the last N days.

    Joins risk_scores → users (via user_id) → departments.
    Returns list of {department, avg_risk, max_risk, user_count, high_count}.

    Requires:
        - risk_scores table (migration 010)
        - users table with department_id column (migration 001)
        - departments table (migration 001)
    """
    sql = text("""
        SELECT
            d.name                              AS department,
            ROUND(AVG(r.raw_score_r)::numeric, 4)  AS avg_risk,
            ROUND(MAX(r.raw_score_r)::numeric, 4)  AS max_risk,
            COUNT(DISTINCT r.user_id)           AS user_count,
            COUNT(CASE WHEN r.risk_band IN ('HIGH', 'CRITICAL') THEN 1 END)
                                                AS high_count
        FROM risk_scores r
        JOIN users u        ON u.id = r.user_id
        JOIN departments d  ON d.id = u.department_id
        WHERE r.computed_at >= NOW() - INTERVAL ':days days'
        GROUP BY d.name
        ORDER BY avg_risk DESC
    """)
    rows = db.execute(sql, {"days": days}).fetchall()
    return [
        {
            "department":  row.department,
            "avg_risk":    float(row.avg_risk),
            "max_risk":    float(row.max_risk),
            "user_count":  row.user_count,
            "high_count":  row.high_count,
        }
        for row in rows
    ]
```

---

### Task 3: M8 Heatmap Endpoint (`backend/app/api/v1/endpoints/heatmap.py`)

```python
"""
app/api/v1/endpoints/heatmap.py
M8 Risk Heatmap Endpoint
"""
from typing import List
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.heatmap_service import aggregate_by_department

router = APIRouter(prefix="/heatmap", tags=["Heatmap — M8"])


@router.get("/department", status_code=200)
def department_heatmap(
    days: int = Query(7, ge=1, le=90, description="Lookback window in days"),
    db: Session = Depends(get_db),
):
    """
    GET /api/v1/heatmap/department

    Returns department-level risk aggregation for the SOC heatmap dashboard.
    Sorted by average risk score descending.
    """
    return aggregate_by_department(db, days=days)
```

Test:
```bash
curl "http://localhost:8000/api/v1/heatmap/department?days=7"
```

Expected:
```json
[
  {"department": "IT", "avg_risk": 0.74, "max_risk": 0.92, "user_count": 5, "high_count": 3},
  {"department": "Finance", "avg_risk": 0.41, "max_risk": 0.65, "user_count": 8, "high_count": 1}
]
```

---

## 👤 Hamza's Tasks (M6 — Alert Lifecycle + Incident Notes)

### Prerequisites Check
- `alerts` and `alert_channel_log` tables exist (migration 009) ✅
- `POST /alerts/dispatch` working from Day 5 ✅
- Incident CRUD working from Day 4 ✅

---

### Task 1: Add Alert GET + Acknowledge Endpoints

Add to `backend/app/api/v1/endpoints/alerts.py` (extend what Day 5 created):

```python
"""
Add these routes to existing alerts.py router (Day 5 file).
"""
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from typing import Optional, List
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.alert import Alert, AlertStatus

# (router already defined in Day 5 — just add the new routes below)


class AcknowledgeRequest(BaseModel):
    acknowledged_by: str
    notes: Optional[str] = None


@router.post("/{alert_id}/acknowledge", status_code=200)
def acknowledge_alert(
    alert_id: int,
    payload: AcknowledgeRequest,
    db: Session = Depends(get_db),
):
    """
    POST /api/v1/alerts/{alert_id}/acknowledge

    SOC analyst acknowledges an alert, stopping escalation timer.
    Sets status to 'sent' + records who acknowledged it.
    """
    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(404, f"Alert {alert_id} not found")
    if alert.status == AlertStatus.sent:
        return {"message": f"Alert {alert_id} already acknowledged.", "alert_id": alert_id}

    alert.status = AlertStatus.sent
    alert.resolved_at = datetime.utcnow()
    # Store acknowledgement in message field
    alert.message = (
        f"{alert.message or ''} | ACK by {payload.acknowledged_by}"
        f"{' — ' + payload.notes if payload.notes else ''}"
    )
    db.commit()
    db.refresh(alert)
    return {
        "alert_id": alert.id,
        "status": alert.status,
        "acknowledged_by": payload.acknowledged_by,
        "resolved_at": alert.resolved_at,
    }
```

Test:
```bash
# First dispatch a test alert
curl -X POST http://localhost:8000/api/v1/alerts/dispatch \
  -H "Content-Type: application/json" \
  -d '{"user_id": "TEST_USER_H", "signal_a": 0.82}'

# Then acknowledge alert id=1
curl -X POST http://localhost:8000/api/v1/alerts/1/acknowledge \
  -H "Content-Type: application/json" \
  -d '{"acknowledged_by": "analyst_hamza", "notes": "Reviewed — false positive"}'
```

---

### Task 2: Alert Escalation Worker (`backend/app/services/alert_escalation_worker.py`)

APScheduler job polling every 60 seconds. Any alert that is still `pending` after 10 minutes gets escalated:

```python
"""
app/services/alert_escalation_worker.py
Alert Escalation Worker — APScheduler job running every 60 seconds.

SLA Rule: If an alert with band HIGH or CRITICAL is still 'pending'
           (not acknowledged) after 10 minutes → escalate severity,
           re-notify, log escalation in alert_channel_log.

Integration: Add to scheduler.py start_scheduler() function.
"""
import logging
from datetime import datetime, timedelta

from app.core.database import SessionLocal
from app.models.alert import Alert, AlertStatus
from app.services.alert_dispatcher import AlertDispatcher

logger = logging.getLogger(__name__)

SLA_MINUTES = 10   # escalate after 10 minutes unacknowledged


def check_and_escalate_alerts() -> None:
    """
    Poll for unacknowledged HIGH/CRITICAL alerts past SLA threshold.
    Re-fires notifications for each overdue alert.
    """
    db = SessionLocal()
    try:
        cutoff_time = datetime.utcnow() - timedelta(minutes=SLA_MINUTES)

        overdue = (
            db.query(Alert)
            .filter(
                Alert.status == AlertStatus.pending,
                Alert.risk_band.in_(["HIGH", "CRITICAL"]),
                Alert.created_at <= cutoff_time,
            )
            .all()
        )

        if overdue:
            logger.warning(
                "[Escalation] %d alert(s) past %d-min SLA — escalating.",
                len(overdue), SLA_MINUTES,
            )

        dispatcher = AlertDispatcher(db)
        for alert in overdue:
            logger.warning(
                "[Escalation] Alert id=%d user=%s band=%s — created=%s",
                alert.id, alert.user_id, alert.risk_band, alert.created_at,
            )
            # Re-dispatch to force another notification
            dispatcher.dispatch(
                user_id=alert.user_id,
                signal_a=alert.signal_a,
                incident_id=alert.incident_id,
            )
            # Update message to record escalation
            alert.message = f"{alert.message or ''} | ESCALATED at {datetime.utcnow()}"
            db.add(alert)

        if overdue:
            db.commit()
            logger.info("[Escalation] Escalated %d alert(s).", len(overdue))

    except Exception as exc:
        logger.error("[Escalation] Worker error: %s", exc)
    finally:
        db.close()
```

Now add this to `backend/app/services/scheduler.py` — patch `start_scheduler()`:

```python
# In scheduler.py — add this import at the top:
from app.services.alert_escalation_worker import check_and_escalate_alerts

# Inside start_scheduler(), add after the existing nightly job:
scheduler.add_job(
    check_and_escalate_alerts,
    trigger="interval",
    seconds=60,
    id="alert_sla_escalation",
    replace_existing=True,
)
logger.info("[Scheduler] Alert SLA escalation job registered (every 60s).")
```

Expected startup log after patch:
```
[Scheduler] APScheduler started. Next run: ...
[Scheduler] Alert SLA escalation job registered (every 60s).
```

---

### Task 3: Incident Notes + Export

Add to `backend/app/api/v1/endpoints/incidents.py`:

```python
"""
Add these routes to existing incidents.py router.
"""
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.incident import IncidentCase


class NoteRequest(BaseModel):
    author: str
    content: str


@router.post("/{incident_id}/notes", status_code=200)
def add_incident_note(
    incident_id: int,
    payload: NoteRequest,
    db: Session = Depends(get_db),
):
    """
    POST /api/v1/incidents/{id}/notes
    Append a timestamped note to the incident summary field.
    """
    incident = db.query(IncidentCase).filter(IncidentCase.id == incident_id).first()
    if not incident:
        raise HTTPException(404, f"Incident {incident_id} not found")

    timestamp = datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
    note_line = f"\n[{timestamp}] {payload.author}: {payload.content}"
    incident.summary = (incident.summary or "") + note_line
    db.commit()
    db.refresh(incident)
    return {
        "incident_id": incident_id,
        "message": "Note appended successfully.",
        "updated_summary": incident.summary,
    }


@router.get("/{incident_id}/export", response_class=PlainTextResponse)
def export_incident(
    incident_id: int,
    db: Session = Depends(get_db),
):
    """
    GET /api/v1/incidents/{id}/export
    Export incident case as a plain-text report.
    (Day 7 will upgrade to PDF using ReportLab.)
    """
    incident = db.query(IncidentCase).filter(IncidentCase.id == incident_id).first()
    if not incident:
        raise HTTPException(404, f"Incident {incident_id} not found")

    report = f"""
BTI INCIDENT CASE REPORT
═══════════════════════════════════════════════════════
Case Number  : {incident.case_number}
User ID      : {incident.user_id}
Severity     : {incident.severity}
Status       : {incident.status}
Assigned To  : {incident.assigned_to or "Unassigned"}
Risk Score   : {incident.risk_score}
Created At   : {incident.created_at}
Updated At   : {incident.updated_at or "N/A"}
───────────────────────────────────────────────────────
SUMMARY / NOTES:
{incident.summary or "No notes recorded."}
═══════════════════════════════════════════════════════
Generated by BTI Insider Threat Detection Platform
Export Time  : {datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC")}
    """.strip()

    return report
```

Test:
```bash
# Add a note
curl -X POST http://localhost:8000/api/v1/incidents/1/notes \
  -H "Content-Type: application/json" \
  -d '{"author": "hamza_analyst", "content": "Reviewed logs — USB transfer confirmed."}'

# Export report
curl http://localhost:8000/api/v1/incidents/1/export
```

---

## ⚙️ Shared: Register Risk + Heatmap Routers in `router.py`

Open `backend/app/api/v1/router.py` and add the two new routers:

```python
# Add these imports alongside existing router includes:
from app.api.v1.endpoints.risk    import router as risk_router
from app.api.v1.endpoints.heatmap import router as heatmap_router

# Then include them:
api_router.include_router(risk_router)
api_router.include_router(heatmap_router)
```

---

## 🏁 Day 6 Verification & Deliverables Checklist

| Track | Task | Acceptance Criteria |
|---|---|---|
| **M** | Migration 010 | `risk_scores` table created in PostgreSQL |
| **M** | `risk_engine.compute_context_score()` | Returns 0.60 for 3/5 indicators True |
| **M** | `risk_engine.fuse_signals()` | R=0.92×0.40 + 0.85×0.35 + 0.60×0.15 + 1.0×0.10 ≈ 0.856 |
| **M** | `POST /risk/compute` | Returns correct `raw_score_r` + `risk_band=CRITICAL` for worked example |
| **M** | DB persistence | Row visible in `risk_scores` after compute call |
| **K** | `pipeline_worker.process_event_risk()` | Signal B from `compute_deviation()` flows into fusion |
| **K** | `aggregate_by_department()` | SQL returns department avg/max risk rows |
| **K** | `GET /heatmap/department` | Returns JSON array sorted by avg_risk |
| **H** | `GET /alerts/` | Returns paginated alert list |
| **H** | `POST /alerts/{id}/acknowledge` | Status changes to `sent`, `resolved_at` populated |
| **H** | `alert_escalation_worker.py` | Scheduler log shows `every 60s` job registered at startup |
| **H** | `POST /incidents/{id}/notes` | Note appended to incident summary with timestamp |
| **H** | `GET /incidents/{id}/export` | Plain-text report returned with correct case data |
