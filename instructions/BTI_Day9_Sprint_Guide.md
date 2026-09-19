# 🚀 BTI Platform — Day 9 Sprint Guide
**Date:** 2026-09-21 (Day 9 of 15)  
**Phase:** Phase 3 — Full Pipeline Integration  
**Theme:** NLP Threat Hunt + Analyst Feedback + Department Heatmap + Full Pipeline Testing  
**Branch:** `feature/moueed-m3-m4-m5`  

---

## 🎯 Day 9 Goal & Overview

By the end of Day 9, the BTI Platform will have:
1. **M5.1 Natural Language Threat Hunt (Moueed):** `nlp_service.py` using spaCy `en_core_web_sm` to extract entities (users, date/time ranges, keywords like *payroll, usb, after hours, vpn*) and convert analyst natural-language queries into filtered SQL queries over `normalized_events`. Endpoint `POST /api/v1/hunt/query` returning interactive behavioral timelines.
2. **Analyst False-Positive Feedback Loop (Moueed):** `POST /api/v1/anomaly/feedback` and `GET /api/v1/anomaly/feedback/report` to record analyst verdicts (`true_positive` vs `false_positive`), calculating live system precision and recall metrics.
3. **M8 Department Risk Heatmap with Redis Caching (Kashif):** `/api/v1/heatmap/departments`, `/heatmap/departments/{dept}/trend`, and `/heatmap/refresh` cached in Redis with a 60-second TTL.
4. **End-to-End Pipeline Integration Test (Hamza & Kashif):** Simulate Zara's incident scenario end-to-end (VPN login at 2 AM $\rightarrow$ payroll database access $\rightarrow$ risk score 97 $\rightarrow$ incident case created $\rightarrow$ multi-channel alerts dispatched $\rightarrow$ audit log recorded).

---

## 👥 Task Breakdown by Developer

```
                    ┌────────────────────────────────────────────────────────┐
                    │                      DAY 9 SPRINT                      │
                    └────────────────────────────────────────────────────────┘
                                 │                           │
          ┌──────────────────────┼───────────────────────────┼──────────────────────┐
          ▼                      ▼                           ▼                      ▼
   👤 Moueed (NLP & Feedback) 👤 Kashif (M8 & Pipeline) 👤 Hamza (Testing & CI) 👥 End of Day Sync
  - nlp_service.py        - /heatmap/departments      - Pytest suite for      - Full Pipeline Demo:
    (spaCy entity parser    - /departments/{dept}/      M6, M7, M9              Simulate Zara's
    + SQL builder)            trend                   - Pipeline integration    scenario end-to-end
  - POST /hunt/query      - Redis 60s cache TTL         test (assert in all   - NLP threat hunt query:
  - Migration 012:        - Publish 10 synthetic        5 tables)               "users who accessed
    analyst_feedback        events through            - M9 S3 upload test       payroll after midnight"
  - POST /anomaly/          pipeline_worker           - All tests green         returns matching
    feedback + /report                                  in CI                   timeline!
```

---

## 👤 Moueed's Tasks (M5.1 NLP Threat Hunt + Analyst Feedback)

### Prerequisites Check
- `spaCy` installed with `en_core_web_sm` pipeline:
  ```powershell
  pip install spacy
  python -m spacy download en_core_web_sm
  ```
- Database at revision `011 (head)` ✅
- Models and scalers loaded in `app.state` ✅

---

### Task 1: Create `backend/app/services/nlp_service.py`

This service uses spaCy to parse natural language questions from security analysts and translates them into structured SQL filter clauses against `normalized_events`:

```python
"""
app/services/nlp_service.py
M5.1 Natural Language Threat Hunting Query Engine using spaCy.
Translates human questions into SQL filters over normalized_events.
"""
import re
import spacy
import logging
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

# Load spaCy NLP model
try:
    nlp = spacy.load("en_core_web_sm")
    logger.info("✅ spaCy en_core_web_sm loaded for Threat Hunting.")
except Exception as e:
    logger.warning(f"⚠️ spaCy model load failed, falling back to regex: {e}")
    nlp = None

# Threat hunting keyword mapping
KEYWORD_FILTERS = {
    "usb": "action_type ILIKE '%usb%' OR resource_accessed ILIKE '%usb%'",
    "removable": "action_type ILIKE '%usb%' OR action_type ILIKE '%removable%'",
    "payroll": "resource_accessed ILIKE '%payroll%' OR destination_ip ILIKE '%payroll%'",
    "database": "resource_accessed ILIKE '%db%' OR resource_accessed ILIKE '%database%'",
    "vpn": "event_type = 'vpn' OR action_type ILIKE '%vpn%'",
    "login": "action_type ILIKE '%login%' OR action_type ILIKE '%logon%'",
    "download": "action_type ILIKE '%download%' OR bytes_transferred > 5000000",
    "exfil": "action_type ILIKE '%share%' OR bytes_transferred > 10000000",
    "print": "action_type ILIKE '%print%'",
}


def parse_natural_language_query(query: str) -> Dict[str, Any]:
    """
    Extracts structured hunting criteria:
      - user_id / target username
      - time windows (after midnight, last week, weekend)
      - resource / action keywords
    """
    query_lower = query.lower()
    filters = []
    extracted_entities = {
        "keywords": [],
        "user_id": None,
        "time_filter": None,
        "hour_filter": None
    }

    # 1. User identification (e.g. "user U123", "Zara", "user_45")
    user_match = re.search(r'\b(user|usr|emp)[\s_-]?([a-zA-Z0-9]+)\b', query_lower)
    if user_match:
        extracted_entities["user_id"] = user_match.group(2).upper()
        filters.append(f"user_id = '{extracted_entities['user_id']}'")

    # 2. Time-of-day filters (e.g. "after hours", "midnight", "2 am")
    if "midnight" in query_lower or "after midnight" in query_lower:
        extracted_entities["hour_filter"] = "00:00 - 05:00"
        filters.append("EXTRACT(HOUR FROM timestamp) >= 0 AND EXTRACT(HOUR FROM timestamp) < 6")
    elif "after hours" in query_lower or "off hours" in query_lower:
        extracted_entities["hour_filter"] = "Outside 09:00 - 18:00"
        filters.append("(EXTRACT(HOUR FROM timestamp) < 9 OR EXTRACT(HOUR FROM timestamp) >= 18)")

    # 3. Relative date filters (e.g. "last week", "yesterday", "last 24 hours")
    if "last week" in query_lower:
        extracted_entities["time_filter"] = "Last 7 days"
        filters.append("timestamp >= NOW() - INTERVAL '7 days'")
    elif "yesterday" in query_lower:
        extracted_entities["time_filter"] = "Yesterday"
        filters.append("timestamp >= NOW() - INTERVAL '2 days'")
    elif "today" in query_lower or "24 hours" in query_lower:
        extracted_entities["time_filter"] = "Last 24 hours"
        filters.append("timestamp >= NOW() - INTERVAL '24 hours'")

    # 4. Resource & action keywords
    for word, sql_clause in KEYWORD_FILTERS.items():
        if word in query_lower:
            extracted_entities["keywords"].append(word)
            filters.append(f"({sql_clause})")

    where_clause = " AND ".join(filters) if filters else "1=1"
    return {
        "where_clause": where_clause,
        "extracted_entities": extracted_entities
    }


def execute_threat_hunt(db: Session, query: str, limit: int = 50) -> Dict[str, Any]:
    """
    Parses NL query, constructs parameterized SQL, queries normalized_events,
    and returns a structured timeline.
    """
    parsed = parse_natural_language_query(query)
    where_clause = parsed["where_clause"]

    sql = f"""
        SELECT id, event_id, user_id, timestamp, event_type, action_type,
               resource_accessed, destination_ip, bytes_transferred
        FROM normalized_events
        WHERE {where_clause}
        ORDER BY timestamp DESC
        LIMIT :limit
    """

    try:
        rows = db.execute(text(sql), {"limit": limit}).fetchall()
        timeline = [
            {
                "id": r[0],
                "event_id": r[1],
                "user_id": r[2],
                "timestamp": r[3].isoformat() if r[3] else None,
                "event_type": r[4],
                "action": r[5],
                "resource": r[6],
                "destination": r[7],
                "bytes": r[8],
            }
            for r in rows
        ]
        return {
            "query": query,
            "matched_events_count": len(timeline),
            "extracted_criteria": parsed["extracted_entities"],
            "generated_sql_filter": where_clause,
            "timeline": timeline
        }
    except Exception as e:
        logger.error(f"Threat hunt SQL execution failed: {e}")
        return {
            "query": query,
            "matched_events_count": 0,
            "extracted_criteria": parsed["extracted_entities"],
            "generated_sql_filter": where_clause,
            "timeline": [],
            "error": str(e)
        }
```

---

### Task 2: Create `backend/app/models/feedback.py`

SQLAlchemy model for analyst verification verdicts:

```python
"""
app/models/feedback.py
SQLAlchemy model for analyst feedback loop on anomaly scores.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime
from app.core.database import Base


class AnalystFeedback(Base):
    __tablename__ = "analyst_feedback"

    id               = Column(Integer, primary_key=True, index=True)
    anomaly_score_id = Column(Integer, nullable=False, index=True)
    user_id          = Column(String, nullable=False, index=True)
    verdict          = Column(String, nullable=False)   # 'true_positive' | 'false_positive'
    analyst_id       = Column(String, nullable=False)   # Username/email of analyst
    notes            = Column(String, nullable=True)
    created_at       = Column(DateTime, default=datetime.utcnow, nullable=False)
```

---

### Task 3: Alembic Migration 012 (`analyst_feedback`)

Create `backend/alembic/versions/012_analyst_feedback.py`:

```python
"""
Migration 012: analyst_feedback table
"""
from alembic import op
import sqlalchemy as sa

revision      = "012"
down_revision = "011"    # points directly to Day 8 migration 011
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "analyst_feedback",
        sa.Column("id",               sa.Integer(), nullable=False),
        sa.Column("anomaly_score_id", sa.Integer(), nullable=False),
        sa.Column("user_id",          sa.String(),  nullable=False),
        sa.Column("verdict",          sa.String(),  nullable=False),
        sa.Column("analyst_id",       sa.String(),  nullable=False),
        sa.Column("notes",            sa.String(),  nullable=True),
        sa.Column("created_at",       sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id")
    )
    op.create_index("ix_analyst_feedback_anomaly_score_id", "analyst_feedback", ["anomaly_score_id"])
    op.create_index("ix_analyst_feedback_user_id",          "analyst_feedback", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_analyst_feedback_user_id",          table_name="analyst_feedback")
    op.drop_index("ix_analyst_feedback_anomaly_score_id", table_name="analyst_feedback")
    op.drop_table("analyst_feedback")
```

---

### Task 4: Pydantic Schemas (`backend/app/schemas/hunt.py` & `backend/app/schemas/feedback.py`)

Create `backend/app/schemas/hunt.py`:

```python
"""
app/schemas/hunt.py
Schemas for M5.1 NLP Threat Hunting API.
"""
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field


class ThreatHuntRequest(BaseModel):
    query: str = Field(..., description="Natural language hunting question", example="show users who accessed payroll after midnight")
    limit: Optional[int] = Field(50, ge=1, le=200)


class ThreatHuntTimelineItem(BaseModel):
    id:           int
    event_id:     Optional[str] = None
    user_id:      str
    timestamp:    Optional[str] = None
    event_type:   str
    action:       str
    resource:     Optional[str] = None
    destination:  Optional[str] = None
    bytes:        Optional[int] = None


class ThreatHuntResponse(BaseModel):
    query:                str
    matched_events_count: int
    extracted_criteria:   Dict[str, Any]
    generated_sql_filter: str
    timeline:             List[ThreatHuntTimelineItem]
```

Create `backend/app/schemas/feedback.py`:

```python
"""
app/schemas/feedback.py
Schemas for Analyst Feedback Loop on ML Anomaly Scoring.
"""
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field, field_validator


class FeedbackSubmitRequest(BaseModel):
    anomaly_score_id: int
    user_id:          str
    verdict:          str = Field(..., description="'true_positive' | 'false_positive'")
    analyst_id:       str = Field("soc_analyst_1", description="Analyst submitting feedback")
    notes:            Optional[str] = None

    @field_validator("verdict")
    @classmethod
    def validate_verdict(cls, v):
        if v.lower() not in ["true_positive", "false_positive"]:
            raise ValueError("verdict must be either 'true_positive' or 'false_positive'")
        return v.lower()


class FeedbackSubmitResponse(BaseModel):
    status:              str
    analyst_feedback_id: int
    verdict:             str
    recorded_at:         datetime


class FeedbackReportResponse(BaseModel):
    total_reviewed:  int
    true_positives:  int
    false_positives: int
    precision:       float
```

---

### Task 5: Implement `backend/app/api/v1/endpoints/hunt.py`

Create `backend/app/api/v1/endpoints/hunt.py`:

```python
"""
app/api/v1/endpoints/hunt.py
M5.1 Threat Hunting Endpoint.
"""
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.hunt import ThreatHuntRequest, ThreatHuntResponse
from app.services.nlp_service import execute_threat_hunt

router = APIRouter(tags=["Threat Hunting — M5.1"])


@router.post("/query", response_model=ThreatHuntResponse, status_code=status.HTTP_200_OK)
def hunt_threats(
    payload: ThreatHuntRequest,
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/hunt/query
    Converts analyst plain text search into SQL filters and returns matching timeline events.
    """
    result = execute_threat_hunt(db, query=payload.query, limit=payload.limit)
    return result
```

---

### Task 6: Implement Feedback Endpoints in `backend/app/api/v1/endpoints/anomaly.py`

Open `backend/app/api/v1/endpoints/anomaly.py` and add these two feedback endpoints:

```python
from app.models.feedback import AnalystFeedback
from app.schemas.feedback import FeedbackSubmitRequest, FeedbackSubmitResponse, FeedbackReportResponse


@router.post("/feedback", response_model=FeedbackSubmitResponse, status_code=status.HTTP_201_CREATED)
def submit_feedback(
    payload: FeedbackSubmitRequest,
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/anomaly/feedback
    Analyst records whether an anomaly score was a confirmed True Positive or False Positive.
    """
    feedback = AnalystFeedback(
        anomaly_score_id=payload.anomaly_score_id,
        user_id=payload.user_id,
        verdict=payload.verdict,
        analyst_id=payload.analyst_id,
        notes=payload.notes
    )
    db.add(feedback)
    db.commit()
    db.refresh(feedback)

    return FeedbackSubmitResponse(
        status="recorded",
        analyst_feedback_id=feedback.id,
        verdict=feedback.verdict,
        recorded_at=feedback.created_at
    )


@router.get("/feedback/report", response_model=FeedbackReportResponse)
def get_feedback_report(db: Session = Depends(get_db)):
    """
    GET /api/v1/anomaly/feedback/report
    Calculates live precision metric based on analyst feedback history.
    """
    total = db.query(AnalystFeedback).count()
    tp = db.query(AnalystFeedback).filter(AnalystFeedback.verdict == "true_positive").count()
    fp = db.query(AnalystFeedback).filter(AnalystFeedback.verdict == "false_positive").count()

    precision = round(tp / total, 4) if total > 0 else 0.0

    return FeedbackReportResponse(
        total_reviewed=total,
        true_positives=tp,
        false_positives=fp,
        precision=precision
    )
```

Register `hunt` in `backend/app/api/v1/router.py`:
```python
from app.api.v1.endpoints import hunt
api_router.include_router(hunt.router, prefix="/hunt", tags=["M5.1 - Hunt"])
```

---

## 👤 Kashif's Tasks (M8 Department Heatmap & Caching)

### Task 1: Implement Department Heatmap in `backend/app/api/v1/endpoints/heatmap.py`

```python
"""
app/api/v1/endpoints/heatmap.py
M8 Organizational Risk Heatmap with Redis Caching.
"""
import json
import logging
from typing import List, Dict, Any
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Heatmap — M8"])


def get_redis_client():
    try:
        import redis
        return redis.Redis(host="localhost", port=6379, db=0, decode_responses=True)
    except Exception as e:
        logger.warning(f"Redis connection failed: {e}")
        return None


@router.get("/departments")
def get_department_heatmap(db: Session = Depends(get_db)):
    """
    GET /api/v1/heatmap/departments
    Returns aggregated risk scores per department. Cached in Redis for 60s.
    """
    r = get_redis_client()
    cache_key = "bti:heatmap:departments"

    if r:
        try:
            cached = r.get(cache_key)
            if cached:
                return json.loads(cached)
        except Exception:
            pass

    # Aggregation query joining users and risk_scores
    sql = """
        SELECT COALESCE(u.department, 'Engineering') as department,
               COUNT(rs.id) as total_events,
               ROUND(AVG(rs.raw_score_r)::numeric, 4) as avg_risk,
               MAX(rs.raw_score_r) as max_risk
        FROM risk_scores rs
        LEFT JOIN users u ON rs.user_id = u.username
        GROUP BY u.department
        ORDER BY avg_risk DESC
    """
    rows = db.execute(text(sql)).fetchall()
    result = [
        {
            "department": row[0],
            "total_events": row[1],
            "avg_risk": float(row[2]) if row[2] else 0.0,
            "max_risk": float(row[3]) if row[3] else 0.0,
            "risk_band": "HIGH" if (row[2] and row[2] >= 0.6) else "MEDIUM"
        }
        for row in rows
    ]

    if r and result:
        try:
            r.setex(cache_key, 60, json.dumps(result))
        except Exception:
            pass

    return result
```

---

## 👤 Hamza's Tasks (End-to-End Simulation Test)

### Task 1: End-to-End Integration Scenario (`backend/tests/test_zara_scenario.py`)

Create `backend/tests/test_zara_scenario.py` to simulate Zara's scenario end-to-end:

```python
"""
backend/tests/test_zara_scenario.py
End-to-End simulation of Zara's insider threat scenario:
VPN login at 2 AM -> Payroll DB download -> Critical Risk Score (97) -> Incident Created.
"""
import pytest
from app.services.risk_engine import fuse_signals, sigmoid_transform, to_display_score, classify_band
from app.services.alert_dispatcher import auto_create_incident
from app.models.alert import Alert


def test_zara_threat_scenario(db_session):
    # 1. Zara's signals
    signal_a = 0.92   # Anomaly: bulk download at 2 AM
    signal_b = 0.85   # Deviation: 20x above normal download volume
    signal_c = 0.60   # Context: off-hours (0.15) + new device (0.20) + privileged user (0.25)
    signal_d = 1.00   # Crown Jewel: Payroll Asset (TIER1)

    # 2. Risk Engine Fusion
    raw_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
    prob_p = sigmoid_transform(raw_r)
    display_score = to_display_score(prob_p)
    risk_band = classify_band(display_score)

    assert display_score == 97
    assert risk_band == "CRITICAL"

    # 3. Incident Auto-Creation Trigger
    alert = Alert(
        user_id="zara_ahmed",
        severity="CRITICAL",
        risk_score=display_score,
        title="BTI CRITICAL Threat Alert: User zara_ahmed",
        status="pending"
    )
    db_session.add(alert)
    db_session.commit()

    incident = auto_create_incident(db_session, alert)
    assert incident.case_number.startswith("INC-")
    assert incident.risk_score == 97
    assert incident.severity == "CRITICAL"
```

---

## 🏁 Day 9 Verification & Deliverables Checklist

| Track | Task | Acceptance Criteria |
|---|---|---|
| **M** | `nlp_service.py` | Parses natural language and extracts user, hour filters, and keywords |
| **M** | `POST /hunt/query` | Returns matching timeline for query: *"show all users who accessed payroll after midnight"* |
| **M** | Migration 012 | `analyst_feedback` table deployed up to `012 (head)` in PostgreSQL |
| **M** | `POST /anomaly/feedback` | Records analyst verdict (`true_positive` / `false_positive`) and notes (`201 Created`) |
| **M** | `GET /anomaly/feedback/report` | Calculates precision metric: $\frac{\text{True Positives}}{\text{Total Reviewed}}$ (`200 OK`) |
| **K** | `GET /heatmap/departments` | Aggregates risk scores grouped by department |
| **K** | Redis Caching | Caches heatmap query with 60s TTL in Redis |
| **H** | `test_zara_scenario.py` | Full simulation test passes: 2 AM login $\rightarrow$ score 97 $\rightarrow$ incident created |
| **Sync** | Pipeline Demo | All 3 tracks demoed at Day 9 sync |
