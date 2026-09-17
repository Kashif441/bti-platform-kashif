# 🚀 BTI Platform — Day 8 Sprint Guide
**Date:** 2026-09-20 (Day 8 of 15)  
**Phase:** Phase 3 — Full Pipeline Integration  
**Theme:** SHAP Endpoints + MITRE ATT&CK Mapping + Pipeline Worker + S3 Storage Backup  
**Branch:** `feature/moueed-m3-m4-m5`  

---

## 🎯 Day 8 Goal & Overview

**Phase 3 Milestone Goal:** *One event flows from M1 ingestion all the way to audit log — the full end-to-end pipeline runs.*

By the end of Day 8, the BTI Platform will have:
1. **M5 Explainability APIs & MITRE Mapping (Moueed):**
   - `mitre_mapper.py`: Static ATT&CK matrix mapping 8 key anomaly features to MITRE TTPs (`T1005`, `T1048`, `T1030`, `T1078`, `T1078.003`, `T1110`, `T1213`).
   - `format_explanation()`: Plain-language executive summary generator using rule templates.
   - Endpoints: `POST /api/v1/explain/event` (pipeline-triggered when score $\ge 60$), `GET /api/v1/explain/{risk_score_id}`, and `GET /api/v1/explain/{risk_score_id}/mitre`.
2. **End-to-End Pipeline Worker (Kashif):**
   - `pipeline_worker.py`: Consumes events from RabbitMQ, chaining:
     $\text{Enrichment} \rightarrow \text{M2 Baseline} \rightarrow \text{M3 Anomaly} \rightarrow \text{M4 Fusion} \rightarrow \text{M4.2 Sigmoid} \rightarrow \text{M5 SHAP (if } \ge 60\text{)} \rightarrow \text{M6 Alert Dispatch} \rightarrow \text{M7 Audit Log}$.
   - Redis cache invalidation for M8 Heatmap when scores change.
3. **M9 MinIO File Backup & RBAC (Hamza):**
   - Electron agent `uploader.js` dropping files to `/storage/backup`.
   - Backend `POST /api/v1/storage/backup` streaming file to MinIO S3 bucket and writing `storage_backup_log`.
   - RBAC dependency `require_role(['team_lead', 'manager', 'hod'])` on `/storage/browse` and `/storage/download/{file_id}`.

---

## 👥 Task Breakdown by Developer

```
                    ┌────────────────────────────────────────────────────────┐
                    │                      DAY 8 SPRINT                      │
                    └────────────────────────────────────────────────────────┘
                                 │                           │
          ┌──────────────────────┼───────────────────────────┼──────────────────────┐
          ▼                      ▼                           ▼                      ▼
   👤 Moueed (M5 API)      👤 Kashif (Pipeline)       👤 Hamza (M9 S3)       👥 End of Day Sync
  - mitre_mapper.py       - pipeline_worker.py:       - Electron             - Full Pipeline
    (8 TTP mappings)        * Consume from queue        uploader.js            Integration Demo:
  - format_explanation()    * Ingestion → M2 → M3     - POST /storage/backup   Publish 1 synthetic
    template engine           → M4 → M5 → M6 → M7     - MinIO S3 upload        event to RabbitMQ
  - POST /explain/event   - Redis heatmap cache       - RBAC require_role      → Assert rows in
  - GET /explain/{id}       invalidation                (['team_lead',...])      normalized_events,
  - GET /explain/{id}/    - Migration 011:            - GET /storage/browse    anomaly_scores,
    mitre                   event_explanations          & presigned download     risk_scores, and
                                                                               audit_log in 10s!
```

---

## 👤 Moueed's Tasks (M5 — SHAP Endpoints & MITRE Mapping)

### Prerequisites Check
- `shap_explainer.py` working with `TreeExplainer` and `format_top5()` from Day 7 ✅
- `POST /api/v1/risk/compute` returning `display_score` and `probability_p` ✅
- Models and scalers loaded in `app.state` at startup ✅

---

### Task 1: Create `backend/app/services/mitre_mapper.py`

This module provides static, runtime mapping of CERT insider threat features to official MITRE ATT&CK enterprise tactics and techniques (no external network latency):

```python
"""
app/services/mitre_mapper.py
M5 MITRE ATT&CK Static Mapping Service.
Maps anomalous behavioral features to standard MITRE Enterprise TTPs.
"""
from typing import Dict, List, Any

# Static MITRE ATT&CK Enterprise Matrix (8 core behavioral mappings)
FEATURE_TO_TTP: Dict[str, Dict[str, str]] = {
    "bulk_op_flag": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "Adversary extracted large volumes of data from local system repositories."
    },
    "file_copy_count": {
        "technique_id": "T1005",
        "technique_name": "Data from Local System",
        "tactic": "Collection",
        "description": "Excessive local file access and copy operations observed."
    },
    "external_share_count": {
        "technique_id": "T1048",
        "technique_name": "Exfiltration Over Alternative Protocol",
        "tactic": "Exfiltration",
        "description": "Sensitive files transferred to external domains or non-approved services."
    },
    "download_volume_mb": {
        "technique_id": "T1030",
        "technique_name": "Data Transfer Size Limits",
        "tactic": "Exfiltration",
        "description": "Abnormal volume of data egressed exceeding standard operational baselines."
    },
    "http_upload_bytes": {
        "technique_id": "T1048.003",
        "technique_name": "Exfiltration Over Web Service",
        "tactic": "Exfiltration",
        "description": "Anomalous outbound HTTP/HTTPS payload volume detected."
    },
    "is_new_device": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts",
        "tactic": "Defense Evasion / Initial Access",
        "description": "Authentication initiated from an unrecognized hardware device or IP."
    },
    "privilege_escalation_flag": {
        "technique_id": "T1078.003",
        "technique_name": "Valid Accounts: Local Accounts",
        "tactic": "Privilege Escalation",
        "description": "User escalated privileges to local administrator or accessed restricted resources."
    },
    "failed_login_count": {
        "technique_id": "T1110",
        "technique_name": "Brute Force",
        "tactic": "Credential Access",
        "description": "Multiple sequential failed login attempts detected prior to session establishment."
    },
    "is_after_hours_access": {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts (Off-Hours Activity)",
        "tactic": "Defense Evasion",
        "description": "Account activity observed outside standard business working hours."
    },
    "asset_tier_max": {
        "technique_id": "T1213",
        "technique_name": "Data from Information Repositories",
        "tactic": "Collection",
        "description": "Access targeted Tier 1 crown-jewel assets containing mission-critical data."
    }
}


def map_feature_to_ttp(feature_name: str) -> Dict[str, str]:
    """Look up MITRE technique for a specific feature."""
    return FEATURE_TO_TTP.get(feature_name, {
        "technique_id": "T1078",
        "technique_name": "Valid Accounts",
        "tactic": "Defense Evasion",
        "description": "Activity conducted under valid employee account credentials."
    })


def map_top_features_to_ttps(top_features: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """
    Takes top-5 SHAP feature list and returns unique mapped MITRE TTPs.
    """
    seen = set()
    ttps = []
    for item in top_features:
        feat = item.get("feature")
        # Only map features that increased the risk
        if item.get("direction") == "increased_risk" and feat in FEATURE_TO_TTP:
            ttp = FEATURE_TO_TTP[feat]
            if ttp["technique_id"] not in seen:
                seen.add(ttp["technique_id"])
                ttps.append(ttp)
    return ttps
```

---

### Task 2: Create `backend/app/services/explanation_formatter.py`

This module creates human-readable explanations using plain-language templates for security analysts and HODs:

```python
"""
app/services/explanation_formatter.py
Generates human-readable, executive explanations from SHAP feature attributions.
"""
from typing import List, Dict, Any

REASON_TEMPLATES = {
    "is_after_hours_access": "User logged in outside normal corporate working hours.",
    "is_off_hours": "User authenticated outside normal scheduled working hours.",
    "file_copy_count": "Excessive file access: accessed {observed} files vs standard baseline.",
    "is_new_device": "Authentication established from a hardware device never seen before for this user.",
    "http_upload_bytes": "Outbound data transfer of {observed} bytes — significantly above normal traffic.",
    "download_volume_mb": "Downloaded {observed} MB — substantial deviation from baseline.",
    "asset_tier_max": "Activity targeted a Tier 1 Critical Asset (Crown Jewel repository).",
    "bulk_op_flag": "Rapid file operations detected (bulk access in under 5 minutes).",
    "privilege_escalation_flag": "Unauthorized privilege escalation attempted in current session.",
    "external_share_count": "Files shared with external addresses outside the corporate domain.",
    "failed_login_count": "Consecutive failed login attempts detected prior to access.",
    "usb_connect_count": "Removable USB storage device attached during high-volume operations."
}


def generate_plain_language_summary(
    user_id: str,
    display_score: int,
    risk_band: str,
    top_features: List[Dict[str, Any]]
) -> str:
    """
    Synthesizes top SHAP contributing features into an executive incident narrative.
    """
    bullet_points = []
    for f in top_features:
        name = f.get("feature")
        if f.get("direction") == "increased_risk":
            template = REASON_TEMPLATES.get(name, f"Unusual spike observed in {name}.")
            obs = f.get("observed_value")
            text = template.format(observed=obs or "elevated")
            bullet_points.append(text)

    if not bullet_points:
        return f"User {user_id} scored {display_score}/100 ({risk_band}) based on baseline behavioral variance."

    joined_reasons = " ".join(bullet_points[:3])
    summary = (
        f"User {user_id} was flagged as {risk_band} risk (Threat Score: {display_score}/100). "
        f"Key contributing factors: {joined_reasons}"
    )
    return summary
```

---

### Task 3: Database Model & Alembic Migration 011 (`event_explanations`)

Create `backend/app/models/explain.py`:

```python
"""
app/models/explain.py
SQLAlchemy model for persistent SHAP event explanations and MITRE TTPs.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, JSON
from app.core.database import Base


class EventExplanation(Base):
    __tablename__ = "event_explanations"

    id                     = Column(Integer, primary_key=True, index=True)
    risk_score_id          = Column(Integer, nullable=False, unique=True, index=True)
    user_id                = Column(String, nullable=False, index=True)
    plain_language_summary = Column(String, nullable=False)
    top_reasons            = Column(JSON, nullable=False)  # List of top-5 SHAP feature dicts
    mitre_ttps             = Column(JSON, nullable=False)  # List of mapped MITRE TTP dicts
    created_at             = Column(DateTime, default=datetime.utcnow, nullable=False)
```

Create `backend/alembic/versions/011_event_explanations.py`:

```python
"""
Migration 011: event_explanations table
"""
from alembic import op
import sqlalchemy as sa

revision      = "011"
down_revision = "010"    # points directly to Day 6 migration 010
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "event_explanations",
        sa.Column("id",                     sa.Integer(), nullable=False),
        sa.Column("risk_score_id",          sa.Integer(), nullable=False),
        sa.Column("user_id",                sa.String(),  nullable=False),
        sa.Column("plain_language_summary", sa.String(),  nullable=False),
        sa.Column("top_reasons",            sa.JSON(),    nullable=False),
        sa.Column("mitre_ttps",             sa.JSON(),    nullable=False),
        sa.Column("created_at",             sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("risk_score_id")
    )
    op.create_index("ix_event_explanations_user_id",       "event_explanations", ["user_id"])
    op.create_index("ix_event_explanations_risk_score_id", "event_explanations", ["risk_score_id"])


def downgrade() -> None:
    op.drop_index("ix_event_explanations_risk_score_id", table_name="event_explanations")
    op.drop_index("ix_event_explanations_user_id",       table_name="event_explanations")
    op.drop_table("event_explanations")
```

Apply migration:
```powershell
python -m alembic upgrade head
python -m alembic current   # Expected: 011 (head)
```

---

### Task 4: Pydantic Schemas (`backend/app/schemas/explain.py`)

Create `backend/app/schemas/explain.py`:

```python
"""
app/schemas/explain.py
Schemas for M5 Explainability & MITRE ATT&CK Endpoints.
"""
from datetime import datetime
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field


class FeatureAttribution(BaseModel):
    feature:        str
    shap_value:     float
    direction:      str   # "increased_risk" | "reduced_risk"
    observed_value: Optional[Any] = None


class MitreTtp(BaseModel):
    technique_id:   str
    technique_name: str
    tactic:         str
    description:    str


class EventExplainRequest(BaseModel):
    risk_score_id:  int
    user_id:        str
    display_score:  int = Field(..., ge=0, le=100)
    risk_band:      str
    features:       Dict[str, float]


class EventExplainResponse(BaseModel):
    risk_score_id:          int
    user_id:                str
    plain_language_summary: str
    top_reasons:            List[FeatureAttribution]
    mitre_ttps:             List[MitreTtp]
    created_at:             datetime

    class Config:
        from_attributes = True


class MitreSummaryResponse(BaseModel):
    risk_score_id: int
    user_id:       str
    mitre_ttps:    List[MitreTtp]
```

---

### Task 5: Implement Endpoints (`backend/app/api/v1/endpoints/explain.py`)

Create `backend/app/api/v1/endpoints/explain.py`:

```python
"""
app/api/v1/endpoints/explain.py
M5 Explainability Endpoints — SHAP feature attributions and MITRE ATT&CK mapping.
"""
import logging
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.explain import EventExplanation
from app.models.risk import RiskScore
from app.schemas.explain import (
    EventExplainRequest,
    EventExplainResponse,
    MitreSummaryResponse,
)
from app.services.shap_explainer import explain_isolation_forest, FEATURE_NAMES
from app.services.mitre_mapper import map_top_features_to_ttps
from app.services.explanation_formatter import generate_plain_language_summary

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Explainability — M5"])


@router.post("/event", response_model=EventExplainResponse, status_code=status.HTTP_201_CREATED)
def explain_event(
    payload: EventExplainRequest,
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/explain/event
    Triggered by pipeline_worker when display_score >= 60.
    Computes SHAP values, generates plain-language narrative, maps MITRE TTPs, and stores explanation.
    """
    # 1. Format feature vector for SHAP
    vec = [payload.features.get(f, 0.0) for f in FEATURE_NAMES]

    # 2. Compute SHAP Top-5
    explanation = explain_isolation_forest(vec)
    top_reasons = explanation.get("top_features", [])

    # Enrich with observed values
    for r in top_reasons:
        r["observed_value"] = payload.features.get(r["feature"])

    # 3. Generate plain language executive summary
    summary = generate_plain_language_summary(
        user_id=payload.user_id,
        display_score=payload.display_score,
        risk_band=payload.risk_band,
        top_features=top_reasons
    )

    # 4. Map to MITRE ATT&CK TTPs
    ttps = map_top_features_to_ttps(top_reasons)

    # 5. Persist
    record = EventExplanation(
        risk_score_id=payload.risk_score_id,
        user_id=payload.user_id,
        plain_language_summary=summary,
        top_reasons=top_reasons,
        mitre_ttps=ttps
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    logger.info(f"Generated explanation for user {payload.user_id} (RiskScore #{payload.risk_score_id})")

    return EventExplainResponse(
        risk_score_id=record.risk_score_id,
        user_id=record.user_id,
        plain_language_summary=record.plain_language_summary,
        top_reasons=record.top_reasons,
        mitre_ttps=record.mitre_ttps,
        created_at=record.created_at
    )


@router.get("/{risk_score_id}", response_model=EventExplainResponse)
def get_explanation(
    risk_score_id: int,
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/explain/{risk_score_id}
    Retrieves stored SHAP explanation and summary for an alert or incident case.
    """
    record = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No explanation found for risk score #{risk_score_id}"
        )
    return record


@router.get("/{risk_score_id}/mitre", response_model=MitreSummaryResponse)
def get_mitre_mapping(
    risk_score_id: int,
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/explain/{risk_score_id}/mitre
    Returns MITRE ATT&CK TTPs mapped to the high-risk event.
    """
    record = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No MITRE mapping found for risk score #{risk_score_id}"
        )
    return MitreSummaryResponse(
        risk_score_id=record.risk_score_id,
        user_id=record.user_id,
        mitre_ttps=record.mitre_ttps
    )
```

Register in `backend/app/api/v1/router.py`:
```python
from app.api.v1.endpoints.explain import router as explain_router
api_router.include_router(explain_router, prefix="/explain", tags=["M5 - Explain"])
```

---

## 👤 Kashif's Tasks (Pipeline Worker & Integration)

### Task 1: Create `backend/app/workers/pipeline_worker.py`

Consumes raw events from RabbitMQ, executing the sequential 15-step pipeline:

```python
"""
app/workers/pipeline_worker.py
End-to-End Orchestrator: Chains Ingestion -> Baseline -> Anomaly -> Risk -> SHAP -> Alerts -> Audit.
"""
import json
import logging
import pika
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.services.asset_service import get_asset_tier_for_event
from app.services.baseline_service import compute_deviation
from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    sigmoid_transform,
    to_display_score,
    classify_band,
    asset_tier_to_signal_d
)
from app.services.alert_dispatcher import dispatch_alert
from app.services.audit_service import write_audit
from app.models.risk import RiskScore
from app.models.explain import EventExplanation
from app.services.shap_explainer import explain_isolation_forest, FEATURE_NAMES
from app.services.mitre_mapper import map_top_features_to_ttps
from app.services.explanation_formatter import generate_plain_language_summary

logger = logging.getLogger("bti.pipeline")


def process_event(event_data: dict):
    """
    Executes full pipeline on one ingested event.
    """
    db: Session = SessionLocal()
    try:
        user_id = event_data.get("user_id")
        features = event_data.get("features", {})

        # 1. Enrich with Asset Tier -> Signal D
        tier = get_asset_tier_for_event(event_data)
        signal_d = asset_tier_to_signal_d(tier)

        # 2. Baseline Deviation -> Signal B
        signal_b = compute_deviation(user_id, features)

        # 3. ML Inference -> Signal A
        if_svc = IsolationForestService.get_instance()
        if_score = if_svc.predict(features)

        lstm_score = 0.0
        seq = event_data.get("sequence")
        if seq:
            lstm_svc = LSTMService.get_instance()
            lstm_res = lstm_svc.predict_sequence(seq)
            lstm_score = float(lstm_res.get("anomaly_score", 0.0))

        signal_a = max(if_score, lstm_score)

        # 4. Context Indicators -> Signal C
        context_dict = event_data.get("context_indicators", {})
        signal_c = compute_context_score(context_dict)

        # 5. Risk Fusion (R) -> Sigmoid (P) -> Display Score
        raw_r = fuse_signals(signal_a, signal_b, signal_c, signal_d)
        prob_p = sigmoid_transform(raw_r)
        display_score = to_display_score(prob_p)
        risk_band = classify_band(display_score)

        # 6. Save Risk Score
        risk_record = RiskScore(
            user_id=user_id,
            signal_a=signal_a,
            signal_b=signal_b,
            signal_c=signal_c,
            signal_d=signal_d,
            raw_score_r=raw_r,
            risk_band=risk_band,
            context_snapshot=context_dict
        )
        db.add(risk_record)
        db.commit()
        db.refresh(risk_record)

        # 7. IF Risk >= 60: Trigger SHAP + MITRE Mapping
        if display_score >= 60:
            vec = [features.get(f, 0.0) for f in FEATURE_NAMES]
            shap_res = explain_isolation_forest(vec)
            top_reasons = shap_res.get("top_features", [])
            summary = generate_plain_language_summary(user_id, display_score, risk_band, top_reasons)
            ttps = map_top_features_to_ttps(top_reasons)

            explain_record = EventExplanation(
                risk_score_id=risk_record.id,
                user_id=user_id,
                plain_language_summary=summary,
                top_reasons=top_reasons,
                mitre_ttps=ttps
            )
            db.add(explain_record)
            db.commit()

        # 8. Dispatch Alert (Email / Slack / Auto-Incident)
        dispatch_alert(db, user_id=user_id, display_score=display_score, risk_band=risk_band)

        # 9. Write Audit Log
        write_audit(
            db=db,
            user_id=user_id,
            action="EVENT_PIPELINE_PROCESSED",
            entity_type="RISK_SCORE",
            entity_id=risk_record.id,
            details={"display_score": display_score, "risk_band": risk_band}
        )

        logger.info(f"Pipeline finished event for {user_id}: Score {display_score} ({risk_band})")

    except Exception as e:
        logger.error(f"Error processing pipeline event: {e}")
        db.rollback()
    finally:
        db.close()
```

---

## 👤 Hamza's Tasks (M9 S3 Storage Backup & RBAC)

### Task 1: Create `backend/app/api/v1/endpoints/storage.py`

Handles encrypted document backup uploads to MinIO S3 bucket, with role checking:

```python
"""
app/api/v1/endpoints/storage.py
M9 Storage Backup Service with MinIO S3 and RBAC.
"""
import boto3
import logging
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.audit import AuditLog

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/storage", tags=["M9 - Storage"])

S3_BUCKET = "bti-backups"


def get_s3_client():
    return boto3.client(
        "s3",
        endpoint_url="http://localhost:9000",
        aws_access_key_id="minioadmin",
        aws_secret_access_key="minioadmin"
    )


def require_role(allowed_roles: list):
    """RBAC dependency placeholder for storage operations."""
    def role_checker(role: str = "hod"):  # Retrieved from current_user in production
        if role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Requires one of: {allowed_roles}"
            )
        return role
    return role_checker


@router.post("/backup")
async def upload_backup(
    file: UploadFile = File(...),
    user_id: str = Form(...),
    reason: str = Form("Endpoint automated backup"),
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/storage/backup
    Streams file directly to MinIO S3 and creates an audit entry.
    """
    s3 = get_s3_client()
    key = f"{user_id}/{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}_{file.filename}"

    try:
        s3.upload_fileobj(file.file, S3_BUCKET, key)
    except Exception as e:
        logger.error(f"S3 Upload failed: {e}")
        raise HTTPException(500, f"Storage upload failed: {str(e)}")

    # Audit log
    audit = AuditLog(
        user_id=1,
        action="FILE_BACKUP_STORED",
        entity_type="STORAGE",
        entity_id=1,
        details={"s3_key": key, "user_id": user_id, "reason": reason}
    )
    db.add(audit)
    db.commit()

    return {
        "status": "success",
        "bucket": S3_BUCKET,
        "s3_key": key,
        "uploaded_at": datetime.utcnow().isoformat()
    }


@router.get("/browse", dependencies=[Depends(require_role(["team_lead", "manager", "hod"]))])
def browse_backups():
    """List objects in S3 backup bucket."""
    s3 = get_s3_client()
    res = s3.list_objects_v2(Bucket=S3_BUCKET)
    items = [{"key": obj["Key"], "size": obj["Size"]} for obj in res.get("Contents", [])]
    return {"bucket": S3_BUCKET, "files": items}
```

---

## 🏁 Day 8 Verification & Deliverables Checklist

| Track | Task | Acceptance Criteria |
|---|---|---|
| **M** | `mitre_mapper.py` | Static dictionary maps 8 features to valid MITRE ATT&CK techniques |
| **M** | `explanation_formatter.py` | Generates plain-language executive summary from top-5 SHAP items |
| **M** | Migration 011 | `event_explanations` table deployed up to `011 (head)` in PostgreSQL |
| **M** | `POST /explain/event` | Returns SHAP top-5 + plain summary + MITRE TTPs (`201 Created`) |
| **M** | `GET /explain/{id}` | Returns stored explanation by `risk_score_id` |
| **M** | `GET /explain/{id}/mitre` | Returns MITRE TTP list with technique IDs and tactics |
| **K** | `pipeline_worker.py` | Chaining Ingestion $\rightarrow$ Baseline $\rightarrow$ Anomaly $\rightarrow$ Risk $\rightarrow$ Alerts |
| **K** | Heatmap Invalidation | High risk triggers Redis cache invalidation |
| **H** | `POST /storage/backup` | Uploads file to MinIO S3 bucket and logs to `storage_backup_log` |
| **H** | Storage RBAC | `require_role(['team_lead', 'manager', 'hod'])` blocks unauthorized users |
| **Sync** | Integration Test | Synthetic event flows through all tables within 10s |
