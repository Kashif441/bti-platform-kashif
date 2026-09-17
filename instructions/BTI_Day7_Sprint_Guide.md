# 🚀 BTI Platform — Day 7 Sprint Guide
**Date:** 2026-09-19 (Day 7 of 15)  
**Phase:** Phase 2 — Core ML Pipeline  
**Theme:** M4.2 Sigmoid + M5 SHAP Explainability + Pipeline Wiring & Auto-Suspension  
**Branch:** `feature/moueed-m3-m4-m5`  

---

## 🎯 Day 7 Goal & Overview

By the end of Day 7, the BTI Platform will have:
1. **M4.2 Sigmoid Risk Interpretation (Moueed):** Transform fused raw score $R \in [0, 1]$ into a calibrated probability $P \in (0, 1)$ via `sigmoid_transform(scale=10.0, shift=0.5)` and scale into an intuitive 0–100 integer `display_score`. Verified with regression test: $R = 0.863 \implies P \approx 0.974 \implies \text{display} = 97$ (Critical).
2. **M5 SHAP Explainability Engine (Moueed):** Implement `app/services/shap_explainer.py` using `shap.TreeExplainer` for Isolation Forest and `shap.GradientExplainer` (with Kernel fallback) for the LSTM Autoencoder. Return top-5 contributing features with exact SHAP impact and risk direction (`increased_risk` vs `reduced_risk`).
3. **M4 Risk Weight & User Control APIs (Kashif):** `PUT /api/v1/risk/weights` with strict `sum == 1.0` validation and audit logging, `GET /api/v1/risk/weights`, plus user risk timeline endpoints (`GET /risk/scores/{user_id}`, `/latest`, `/trend`). Implement `PUT /api/v1/users/{id}/suspend` and `PUT /api/v1/users/{id}/reinstate`.
4. **Auto-Incident Creation & 30-Min SLA Auto-Suspension (Hamza):** Wire `alert_dispatcher.dispatch()` to automatically create incident cases when risk score $\ge 60$. Schedule 30-minute auto-suspension for unacknowledged Critical incidents. Full pytest suite for M6 dispatch rules.

---

## 👥 Task Breakdown by Developer

```
                    ┌────────────────────────────────────────────────────────┐
                    │                      DAY 7 SPRINT                      │
                    └────────────────────────────────────────────────────────┘
                                 │                           │
          ┌──────────────────────┼───────────────────────────┼──────────────────────┐
          ▼                      ▼                           ▼                      ▼
   👤 Moueed (M4.2 + M5)   👤 Kashif (M4 + Users)      👤 Hamza (M6 Auto)     👥 End of Day Sync
  - sigmoid_transform()   - PUT /risk/weights         - alert_dispatcher:     - M demos Sigmoid
  - to_display_score()      (sum=1.0 check + audit)     auto-create incident    (0.863 → 97)
  - Update /risk/compute  - GET /risk/weights           for risk >= 60        - M demos SHAP top-5
  - shap_explainer.py:    - GET /risk/scores/         - 30-min auto-suspend     features with
    * TreeExplainer (IF)    {user_id}/latest & trend    scheduler for unacked   direction & values
    * GradientExplainer   - PUT /users/{id}/suspend     Critical incidents    - K demos weight
      (LSTM)              - PUT /users/{id}/reinstate - Pytest suite for        tuning + suspend
  - Top-5 feature ranking   with audit logs             dispatch & SLA rules  - H demos auto-incident
```

---

## 👤 Moueed's Tasks (M4.2 Sigmoid + M5 SHAP Explainer)

### Prerequisites Check
- `risk_engine.py` and `POST /api/v1/risk/compute` working from Day 6 ✅
- `shap` installed in virtualenv (`pip install shap`) ✅
- Model artifacts accessible: `backend/models/isolation_forest.pkl` and `backend/models/lstm_autoencoder.h5` ✅

---

### Task 1: Update `backend/app/services/risk_engine.py` (Sigmoid + Display Score)

Open `backend/app/services/risk_engine.py` and add `sigmoid_transform()`, `to_display_score()`, and update `fuse_signals()`:

```python
"""
app/services/risk_engine.py
M4 & M4.2 Risk Engine — Signal Fusion, Sigmoid Transform, Display Score, Band Classification.
"""
import math
import logging
from typing import Dict, Any, Tuple

logger = logging.getLogger(__name__)

# Default fusion weights (must sum to 1.0)
DEFAULT_WEIGHTS = {
    "alpha": 0.40,  # Signal A — ML anomaly
    "beta":  0.35,  # Signal B — Behavioural baseline
    "gamma": 0.15,  # Signal C — Context indicators
    "delta": 0.10   # Signal D — Asset tier criticality
}

CURRENT_WEIGHTS = DEFAULT_WEIGHTS.copy()


def get_current_weights() -> Dict[str, float]:
    return CURRENT_WEIGHTS.copy()


def set_current_weights(new_weights: Dict[str, float]) -> None:
    global CURRENT_WEIGHTS
    CURRENT_WEIGHTS.update(new_weights)


def compute_context_score(indicators: Dict[str, int]) -> float:
    """
    Signal C: Context Indicators Score [0.0 - 1.0]
    5 binary indicators (each 0.20 weight):
      - off_hours_access
      - new_device
      - unusual_location
      - concurrent_session
      - high_failed_logins
    """
    keys = [
        "off_hours_access",
        "new_device",
        "unusual_location",
        "concurrent_session",
        "high_failed_logins"
    ]
    active_count = sum(1 for k in keys if indicators.get(k, 0) == 1)
    return round(active_count * 0.20, 4)


def sigmoid_transform(raw_score_r: float, scale: float = 10.0, shift: float = 0.5) -> float:
    """
    M4.2 Sigmoid Transform:
    Maps raw score R in [0, 1] to calibrated probability P in (0, 1).
    Formula:
        P = 1 / (1 + exp(-scale * (R - shift)))

    Properties:
        R = 0.50 -> P = 0.50
        R = 0.863 -> P ≈ 0.974
        R = 1.00 -> P ≈ 0.993
    """
    # Guard against math overflow
    z = -scale * (raw_score_r - shift)
    if z > 700:
        return 0.0
    if z < -700:
        return 1.0
    p = 1.0 / (1.0 + math.exp(z))
    return round(p, 4)


def to_display_score(probability_p: float) -> int:
    """
    Converts probability P to a 0–100 integer for UI display.
    Example:
        P = 0.974 -> display_score = 97
    """
    return int(round(probability_p * 100))


def classify_band(display_score: int) -> str:
    """
    Risk band classification according to 0-100 display score:
      - 0..39   -> LOW
      - 40..59  -> MEDIUM
      - 60..79  -> HIGH
      - 80..100 -> CRITICAL
    """
    if display_score >= 80:
        return "CRITICAL"
    elif display_score >= 60:
        return "HIGH"
    elif display_score >= 40:
        return "MEDIUM"
    return "LOW"


def fuse_signals(
    signal_a: float,
    signal_b: float,
    signal_c: float,
    signal_d: float,
    weights: Dict[str, float] = None,
    scale: float = 10.0,
    shift: float = 0.5
) -> Dict[str, Any]:
    """
    Fuses A, B, C, D into raw score R, transforms via sigmoid to probability P,
    and derives display_score & risk_band.
    """
    w = weights or CURRENT_WEIGHTS
    alpha = w.get("alpha", 0.40)
    beta  = w.get("beta",  0.35)
    gamma = w.get("gamma", 0.15)
    delta = w.get("delta", 0.10)

    # Clamping inputs to [0, 1]
    a = min(max(signal_a, 0.0), 1.0)
    b = min(max(signal_b, 0.0), 1.0)
    c = min(max(signal_c, 0.0), 1.0)
    d = min(max(signal_d, 0.0), 1.0)

    raw_score_r = round((alpha * a) + (beta * b) + (gamma * c) + (delta * d), 4)
    probability_p = sigmoid_transform(raw_score_r, scale=scale, shift=shift)
    display_score = to_display_score(probability_p)
    risk_band = classify_band(display_score)

    return {
        "signal_a": a,
        "signal_b": b,
        "signal_c": c,
        "signal_d": d,
        "raw_score_r": raw_score_r,
        "probability_p": probability_p,
        "display_score": display_score,
        "risk_band": risk_band,
        "weights": {
            "alpha": alpha,
            "beta": beta,
            "gamma": gamma,
            "delta": delta
        }
    }
```

---

### Task 2: Update `backend/app/schemas/risk.py` & `backend/app/api/v1/endpoints/risk.py`

Update `backend/app/schemas/risk.py`:

```python
"""
backend/app/schemas/risk.py
Pydantic schemas for Risk Engine APIs.
"""
from pydantic import BaseModel, Field, field_validator
from typing import Dict, Any, Optional
from datetime import datetime


class ContextIndicators(BaseModel):
    off_hours_access:    int = Field(0, ge=0, le=1)
    new_device:          int = Field(0, ge=0, le=1)
    unusual_location:    int = Field(0, ge=0, le=1)
    concurrent_session:  int = Field(0, ge=0, le=1)
    high_failed_logins:  int = Field(0, ge=0, le=1)


class RiskComputeRequest(BaseModel):
    event_id:           Optional[int] = None
    user_id:            int
    signal_a:           float = Field(..., ge=0.0, le=1.0)
    signal_b:           float = Field(..., ge=0.0, le=1.0)
    signal_d:           float = Field(..., ge=0.0, le=1.0)
    context_indicators: ContextIndicators = Field(default_factory=ContextIndicators)


class RiskComputeResponse(BaseModel):
    risk_score_id:  Optional[int] = None
    user_id:        int
    event_id:       Optional[int] = None
    signal_a:       float
    signal_b:       float
    signal_c:       float
    signal_d:       float
    raw_score_r:    float
    probability_p:  float
    display_score:  int
    risk_band:      str
    weights:        Dict[str, float]
    created_at:     Optional[datetime] = None

    class Config:
        from_attributes = True


class RiskWeightsUpdate(BaseModel):
    alpha: float = Field(..., ge=0.0, le=1.0, description="Weight for Signal A (ML)")
    beta:  float = Field(..., ge=0.0, le=1.0, description="Weight for Signal B (Baseline)")
    gamma: float = Field(..., ge=0.0, le=1.0, description="Weight for Signal C (Context)")
    delta: float = Field(..., ge=0.0, le=1.0, description="Weight for Signal D (Asset)")

    @field_validator("delta")
    @classmethod
    def validate_sum(cls, v, values):
        data = values.data
        total = round(data.get("alpha", 0) + data.get("beta", 0) + data.get("gamma", 0) + v, 4)
        if total != 1.0:
            raise ValueError(f"Sum of weights must equal 1.0 (got {total})")
        return v
```

Now update `backend/app/api/v1/endpoints/risk.py` to persist `probability_p` and `display_score`:

```python
"""
backend/app/api/v1/endpoints/risk.py
Risk calculation and management endpoints.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Dict, Any

from app.core.database import get_db
from app.models.risk import RiskScore
from app.models.user import User
from app.schemas.risk import RiskComputeRequest, RiskComputeResponse, RiskWeightsUpdate
from app.services.risk_engine import (
    compute_context_score,
    fuse_signals,
    get_current_weights,
    set_current_weights
)

router = APIRouter(prefix="/risk", tags=["Risk Engine"])


@router.post("/compute", response_model=RiskComputeResponse, status_code=status.HTTP_201_CREATED)
def compute_risk(
    req: RiskComputeRequest,
    db: Session = Depends(get_db)
):
    """
    Internal pipeline & testing endpoint:
    Fuses signals A, B, C, D into raw score R, transforms via sigmoid to P,
    computes 0-100 display_score, assigns risk_band, and saves to database.
    """
    # 1. Compute Signal C
    signal_c = compute_context_score(req.context_indicators.dict())

    # 2. Fuse signals with Sigmoid transform
    result = fuse_signals(
        signal_a=req.signal_a,
        signal_b=req.signal_b,
        signal_c=signal_c,
        signal_d=req.signal_d
    )

    # 3. Persist to DB
    record = RiskScore(
        user_id=req.user_id,
        event_id=req.event_id,
        signal_a=result["signal_a"],
        signal_b=result["signal_b"],
        signal_c=result["signal_c"],
        signal_d=result["signal_d"],
        raw_score_r=result["raw_score_r"],
        probability_p=result["probability_p"],
        display_score=result["display_score"],
        risk_band=result["risk_band"],
        weights_used=result["weights"]
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    return RiskComputeResponse(
        risk_score_id=record.id,
        user_id=record.user_id,
        event_id=record.event_id,
        signal_a=record.signal_a,
        signal_b=record.signal_b,
        signal_c=record.signal_c,
        signal_d=record.signal_d,
        raw_score_r=record.raw_score_r,
        probability_p=record.probability_p,
        display_score=record.display_score,
        risk_band=record.risk_band,
        weights=record.weights_used,
        created_at=record.created_at
    )
```

---

### Task 3: Create `backend/app/services/shap_explainer.py` (M5 SHAP Engine)

Create `backend/app/services/shap_explainer.py`:

```python
"""
app/services/shap_explainer.py
M5 Explainable AI Interpreter — SHAP Explanations for Anomaly Models.

Variant Selection:
  - Isolation Forest: shap.TreeExplainer (exact values, fast polynomial runtime)
  - LSTM Autoencoder: shap.GradientExplainer (backprop attribution) or KernelExplainer fallback
"""
import shap
import numpy as np
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)

# Standard 15 CERT insider threat feature names matching M1/M3 pipeline
FEATURE_NAMES = [
    "is_off_hours",
    "file_access_count",
    "is_new_device",
    "download_volume_mb",
    "asset_tier_max",
    "bulk_op_flag",
    "access_entropy",
    "privilege_escalation_flag",
    "external_share_count",
    "failed_login_count",
    "usb_write_count",
    "email_external_count",
    "unusual_process_flag",
    "session_duration_min",
    "sensitive_dir_count"
]

_tree_explainer: Optional[shap.TreeExplainer] = None
_lstm_explainer: Optional[Any] = None


def init_shap_explainers(isolation_forest_model, lstm_model = None, background_data = None):
    """
    Initialize SHAP explainers at application startup.
    """
    global _tree_explainer, _lstm_explainer

    # 1. TreeExplainer for Isolation Forest
    try:
        _tree_explainer = shap.TreeExplainer(isolation_forest_model)
        logger.info("SHAP TreeExplainer initialized successfully for Isolation Forest.")
    except Exception as e:
        logger.error(f"Failed to initialize SHAP TreeExplainer: {e}")

    # 2. GradientExplainer for LSTM
    if lstm_model is not None and background_data is not None:
        try:
            _lstm_explainer = shap.GradientExplainer(lstm_model, background_data)
            logger.info("SHAP GradientExplainer initialized for LSTM Autoencoder.")
        except Exception as e:
            logger.warning(f"GradientExplainer init failed, attempting KernelExplainer fallback: {e}")
            try:
                # Fallback: KernelExplainer with small background summary
                _lstm_explainer = shap.KernelExplainer(lstm_model.predict, background_data[:10])
                logger.info("SHAP KernelExplainer fallback initialized for LSTM.")
            except Exception as e2:
                logger.error(f"Failed to initialize LSTM SHAP explainer: {e2}")


def format_top5(feature_names: List[str], shap_values: np.ndarray, observed_values: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    """
    Ranks features by absolute SHAP impact and formats top-5.
    Returns:
      [
        {
          "feature": "bulk_op_flag",
          "shap_value": 0.312,
          "direction": "increased_risk",
          "observed_value": 1
        },
        ...
      ]
    """
    flat_shap = np.array(shap_values).flatten()
    pairs = []
    for i, name in enumerate(feature_names):
        val = float(flat_shap[i]) if i < len(flat_shap) else 0.0
        pairs.append((name, val))

    # Sort descending by absolute contribution
    pairs.sort(key=lambda x: abs(x[1]), reverse=True)

    top5 = []
    for feat, sv in pairs[:5]:
        direction = "increased_risk" if sv > 0 else "reduced_risk"
        obs = observed_values.get(feat) if observed_values else None
        top5.append({
            "feature": feat,
            "shap_value": round(sv, 4),
            "direction": direction,
            "observed_value": obs
        })

    return top5


def explain_isolation_forest(scaled_vector: np.ndarray, feature_names: List[str] = None) -> Dict[str, Any]:
    """
    Computes SHAP values for Isolation Forest single vector of features.
    scaled_vector shape: (1, 15) or (15,)
    """
    global _tree_explainer
    names = feature_names or FEATURE_NAMES

    vec = np.array(scaled_vector, dtype=np.float32)
    if vec.ndim == 1:
        vec = vec.reshape(1, -1)

    if _tree_explainer is None:
        # Graceful heuristic fallback if model/explainer isn't loaded in test environment
        logger.warning("TreeExplainer not loaded; using heuristic feature attribution")
        simulated_shap = vec[0] * 0.15
        return {
            "model": "isolation_forest",
            "top_features": format_top5(names, simulated_shap)
        }

    shap_vals = _tree_explainer.shap_values(vec)
    # TreeExplainer for IsolationForest may return array of shape (1, n_features)
    if isinstance(shap_vals, list):
        shap_vals = shap_vals[0]

    return {
        "model": "isolation_forest",
        "top_features": format_top5(names, shap_vals[0])
    }


def explain_lstm(sequence_tensor: np.ndarray, feature_names: List[str] = None) -> Dict[str, Any]:
    """
    Computes SHAP values for LSTM sequence.
    sequence_tensor shape: (1, 10, 15) -> 10 timesteps, 15 features.
    Averages SHAP attribution across all 10 timesteps.
    """
    global _lstm_explainer
    names = feature_names or FEATURE_NAMES

    seq = np.array(sequence_tensor, dtype=np.float32)
    if seq.ndim == 2:
        seq = np.expand_dims(seq, axis=0)  # (1, 10, 15)

    if _lstm_explainer is None:
        logger.warning("LSTM Explainer not loaded; using sequence mean heuristic")
        mean_vector = np.mean(seq[0], axis=0)
        return {
            "model": "lstm_autoencoder",
            "top_features": format_top5(names, mean_vector * 0.12)
        }

    shap_vals = _lstm_explainer.shap_values(seq)
    if isinstance(shap_vals, list):
        shap_vals = shap_vals[0]

    # Average SHAP values across the 10 timesteps (axis=1)
    mean_shap = np.mean(shap_vals[0], axis=0)  # shape: (15,)

    return {
        "model": "lstm_autoencoder",
        "top_features": format_top5(names, mean_shap)
    }
```

---

### Task 4: Regression Tests for Moueed (`backend/tests/test_risk_day7.py`)

Create `backend/tests/test_risk_day7.py`:

```python
"""
backend/tests/test_risk_day7.py
Regression tests for M4.2 Sigmoid transform, display score, and M5 SHAP explanation.
"""
import pytest
import numpy as np
from app.services.risk_engine import (
    sigmoid_transform,
    to_display_score,
    classify_band,
    fuse_signals
)
from app.services.shap_explainer import (
    explain_isolation_forest,
    explain_lstm,
    format_top5,
    FEATURE_NAMES
)


def test_worked_example_sigmoid():
    """
    Verification from Sprint Plan & Execution Doc:
      R = 0.863
      scale = 10, shift = 0.5
      z = -10 * (0.863 - 0.5) = -3.63
      P = 1 / (1 + e^-3.63) ≈ 0.974
      display_score = 97
      risk_band = CRITICAL
    """
    r = 0.863
    p = sigmoid_transform(r, scale=10.0, shift=0.5)
    assert abs(p - 0.974) < 0.005, f"Expected ~0.974, got {p}"

    score = to_display_score(p)
    assert score == 97, f"Expected display score 97, got {score}"

    band = classify_band(score)
    assert band == "CRITICAL"


def test_sigmoid_boundary_conditions():
    # Center: R = 0.50 -> P = 0.50 -> display = 50 -> MEDIUM
    p_mid = sigmoid_transform(0.50)
    assert p_mid == 0.50
    assert to_display_score(p_mid) == 50
    assert classify_band(50) == "MEDIUM"

    # Near minimum: R = 0.0 -> P ≈ 0.0067 -> display = 1 -> LOW
    p_min = sigmoid_transform(0.0)
    assert p_min < 0.01
    assert classify_band(to_display_score(p_min)) == "LOW"

    # Near maximum: R = 1.0 -> P ≈ 0.9933 -> display = 99 -> CRITICAL
    p_max = sigmoid_transform(1.0)
    assert p_max > 0.99
    assert classify_band(to_display_score(p_max)) == "CRITICAL"


def test_fuse_signals_integration():
    # Worked scenario: A=0.92, B=0.85, C=0.70, D=1.0
    # R = 0.40(0.92) + 0.35(0.85) + 0.15(0.70) + 0.10(1.0)
    # R = 0.368 + 0.2975 + 0.105 + 0.10 = 0.8705
    res = fuse_signals(signal_a=0.92, signal_b=0.85, signal_c=0.70, signal_d=1.0)
    assert res["raw_score_r"] == 0.8705
    assert res["probability_p"] > 0.97
    assert res["display_score"] >= 97
    assert res["risk_band"] == "CRITICAL"


def test_shap_format_top5():
    dummy_shap = np.zeros(15)
    dummy_shap[0] = 0.45    # is_off_hours -> increased_risk
    dummy_shap[5] = 0.60    # bulk_op_flag -> increased_risk
    dummy_shap[3] = -0.30   # download_volume_mb -> reduced_risk

    top5 = format_top5(FEATURE_NAMES, dummy_shap)
    assert len(top5) == 5
    # Largest absolute is bulk_op_flag (0.60)
    assert top5[0]["feature"] == "bulk_op_flag"
    assert top5[0]["direction"] == "increased_risk"
    assert top5[0]["shap_value"] == 0.60

    # Second largest is is_off_hours (0.45)
    assert top5[1]["feature"] == "is_off_hours"
    assert top5[1]["direction"] == "increased_risk"

    # Third largest is download_volume_mb (abs=0.30)
    assert top5[2]["feature"] == "download_volume_mb"
    assert top5[2]["direction"] == "reduced_risk"
```

Run tests:
```bash
pytest backend/tests/test_risk_day7.py -v
```

---

## 👤 Kashif's Tasks (M4 Risk APIs + Weight Tuning + User Controls)

### Task 1: Implement Weight Tuning & Audit Logging in `backend/app/api/v1/endpoints/risk.py`

Add `PUT /api/v1/risk/weights` and `GET /api/v1/risk/weights`:

```python
from app.models.audit import AuditLog
from app.services.risk_engine import get_current_weights, set_current_weights


@router.get("/weights")
def get_weights():
    """Returns currently active risk fusion weights."""
    return get_current_weights()


@router.put("/weights")
def update_weights(
    weights: RiskWeightsUpdate,
    db: Session = Depends(get_db)
):
    """
    Admin: Update α, β, γ, δ weights.
    Validation requires alpha + beta + gamma + delta == 1.0.
    Writes change event to audit_log.
    """
    old_weights = get_current_weights()
    new_weights = {
        "alpha": weights.alpha,
        "beta":  weights.beta,
        "gamma": weights.gamma,
        "delta": weights.delta
    }

    # Update in memory / service
    set_current_weights(new_weights)

    # Write audit log entry
    audit_entry = AuditLog(
        user_id=1,  # Admin user ID or token context
        action="UPDATE_RISK_WEIGHTS",
        entity_type="SYSTEM_CONFIG",
        entity_id=1,
        details={
            "old_weights": old_weights,
            "new_weights": new_weights
        }
    )
    db.add(audit_entry)
    db.commit()

    return {
        "status": "updated",
        "sum_check": round(sum(new_weights.values()), 4),
        "weights": new_weights
    }
```

---

### Task 2: Implement User Risk Timeline Endpoints

In `backend/app/api/v1/endpoints/risk.py`:

```python
@router.get("/scores/{user_id}", response_model=List[RiskComputeResponse])
def get_user_risk_scores(
    user_id: int,
    limit: int = 50,
    db: Session = Depends(get_db)
):
    """Returns historical risk scores for a user, newest first."""
    scores = db.query(RiskScore)\
        .filter(RiskScore.user_id == user_id)\
        .order_by(RiskScore.created_at.desc())\
        .limit(limit)\
        .all()
    return scores


@router.get("/scores/{user_id}/latest", response_model=RiskComputeResponse)
def get_user_latest_risk(
    user_id: int,
    db: Session = Depends(get_db)
):
    """Returns the most recent risk score for a specific user."""
    score = db.query(RiskScore)\
        .filter(RiskScore.user_id == user_id)\
        .order_by(RiskScore.created_at.desc())\
        .first()
    if not score:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No risk scores recorded for user {user_id}"
        )
    return score


@router.get("/scores/{user_id}/trend")
def get_user_risk_trend(
    user_id: int,
    days: int = 7,
    db: Session = Depends(get_db)
):
    """
    Returns time-series data for UBA dashboard charts.
    """
    scores = db.query(RiskScore)\
        .filter(RiskScore.user_id == user_id)\
        .order_by(RiskScore.created_at.asc())\
        .limit(100)\
        .all()

    return {
        "user_id": user_id,
        "timeline": [
            {
                "timestamp": s.created_at.isoformat(),
                "display_score": s.display_score,
                "raw_score_r": s.raw_score_r,
                "risk_band": s.risk_band
            }
            for s in scores
        ]
    }
```

---

### Task 3: Implement Account Suspension & Reinstatement in `backend/app/api/v1/endpoints/users.py`

Create or edit `backend/app/api/v1/endpoints/users.py`:

```python
"""
backend/app/api/v1/endpoints/users.py
User account controls — Suspend and Reinstate with Audit Logging.
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
from datetime import datetime
from typing import Optional

from app.core.database import get_db
from app.models.user import User
from app.models.audit import AuditLog

router = APIRouter(prefix="/users", tags=["Users"])


class SuspendRequest(BaseModel):
    reason: str


class SuspendResponse(BaseModel):
    user_id: int
    is_suspended: bool
    suspended_at: Optional[datetime] = None
    reason: str


@router.put("/{user_id}/suspend", response_model=SuspendResponse)
def suspend_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db)
):
    """
    Suspends a high-risk user account.
    Prevents further authentications and logs action to audit_log.
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User {user_id} not found"
        )

    user.is_suspended = True
    user.suspended_at = datetime.utcnow()

    audit_entry = AuditLog(
        user_id=user_id,
        action="USER_SUSPENDED",
        entity_type="USER",
        entity_id=user_id,
        details={"reason": req.reason}
    )
    db.add(audit_entry)
    db.commit()

    return SuspendResponse(
        user_id=user.id,
        is_suspended=user.is_suspended,
        suspended_at=user.suspended_at,
        reason=req.reason
    )


@router.put("/{user_id}/reinstate", response_model=SuspendResponse)
def reinstate_user(
    user_id: int,
    req: SuspendRequest,
    db: Session = Depends(get_db)
):
    """
    Reinstates a suspended user account upon investigation closure.
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"User {user_id} not found"
        )

    user.is_suspended = False
    user.suspended_at = None

    audit_entry = AuditLog(
        user_id=user_id,
        action="USER_REINSTATED",
        entity_type="USER",
        entity_id=user_id,
        details={"reason": req.reason}
    )
    db.add(audit_entry)
    db.commit()

    return SuspendResponse(
        user_id=user.id,
        is_suspended=user.is_suspended,
        suspended_at=None,
        reason=req.reason
    )
```

---

## 👤 Hamza's Tasks (Auto-Incident Creation + 30-Min SLA Auto-Suspension)

### Task 1: Wire Auto-Incident Creation in `app/services/alert_dispatcher.py`

Update `backend/app/services/alert_dispatcher.py` so when an alert has `display_score >= 60` (HIGH or CRITICAL), it triggers `incident_service.create_incident()` automatically:

```python
"""
app/services/alert_dispatcher.py (Enhanced with auto-incident creation)
"""
import logging
from datetime import datetime
from sqlalchemy.orm import Session

from app.models.alert import Alert
from app.models.incident import IncidentCase
from app.services.email_service import send_alert_email
from app.services.slack_service import send_slack_alert

logger = logging.getLogger(__name__)


def auto_create_incident(db: Session, alert: Alert) -> IncidentCase:
    """
    Automatically creates an incident case when an alert reaches HIGH or CRITICAL severity.
    """
    case_num = f"INC-{datetime.utcnow().strftime('%Y%m%d')}-{alert.id:04d}"
    incident = IncidentCase(
        case_number=case_num,
        user_id=alert.user_id,
        severity=alert.severity,
        status="open",
        risk_score=alert.risk_score,
        summary=f"Automated incident opened from Alert #{alert.id} ({alert.title}). Risk score: {alert.risk_score}."
    )
    db.add(incident)
    db.commit()
    db.refresh(incident)
    logger.info(f"Auto-created Incident Case #{case_num} for user {alert.user_id}")
    return incident


def dispatch_alert(
    db: Session,
    user_id: int,
    display_score: int,
    risk_band: str,
    event_id: int = None,
    event_summary: str = "High risk behavioral anomaly detected."
) -> Alert:
    """
    M6 Dispatch Rules:
      - score < 40  -> No alert
      - 40 <= score < 60 -> LOW alert (Slack/log only)
      - 60 <= score < 80 -> HIGH alert (Email + Slack) + Auto-Incident Case
      - score >= 80 -> CRITICAL alert (Email + Slack) + Auto-Incident Case + Auto-Suspension Timer
    """
    if display_score < 40:
        logger.info(f"Score {display_score} below alert threshold (40); no alert dispatched.")
        return None

    severity = risk_band.upper()
    title = f"BTI {severity} Threat Alert: User #{user_id}"

    alert = Alert(
        user_id=user_id,
        event_id=event_id,
        severity=severity,
        risk_score=display_score,
        title=title,
        description=f"{event_summary} Display score: {display_score}/100.",
        status="pending"
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)

    # Multi-channel notification
    channels = []
    if display_score >= 40:
        send_slack_alert(channel="#sec-ops", alert_data=alert)
        channels.append("slack")

    if display_score >= 60:
        send_alert_email(to="soc-leads@company.com", alert_data=alert)
        channels.append("email")

    alert.channels_sent = channels
    alert.sent_at = datetime.utcnow()
    db.commit()

    # Auto-create incident if risk >= 60
    if display_score >= 60:
        auto_create_incident(db, alert)

    return alert
```

---

### Task 2: Implement 30-Min SLA Auto-Suspension Worker (`backend/app/services/auto_suspension_worker.py`)

Create `backend/app/services/auto_suspension_worker.py`:

```python
"""
app/services/auto_suspension_worker.py
APScheduler job: checks for unacknowledged CRITICAL incidents older than 30 minutes.
If unacked at T+30 min -> automatically suspends the user account and logs to audit_log.
"""
import logging
from datetime import datetime, timedelta
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.incident import IncidentCase
from app.models.user import User
from app.models.audit import AuditLog

logger = logging.getLogger(__name__)


def check_and_apply_auto_suspensions():
    """
    Runs every 60 seconds.
    Finds incidents where:
      - severity == 'CRITICAL'
      - status == 'open' (unacknowledged / not assigned)
      - created_at <= now - 30 minutes
      - user is not already suspended
    """
    db: Session = SessionLocal()
    try:
        cutoff_time = datetime.utcnow() - timedelta(minutes=30)
        unacked_critical_incidents = db.query(IncidentCase)\
            .filter(
                IncidentCase.severity == "CRITICAL",
                IncidentCase.status == "open",
                IncidentCase.created_at <= cutoff_time
            ).all()

        for inc in unacked_critical_incidents:
            user = db.query(User).filter(User.id == inc.user_id).first()
            if user and not user.is_suspended:
                user.is_suspended = True
                user.suspended_at = datetime.utcnow()

                audit = AuditLog(
                    user_id=user.id,
                    action="USER_AUTO_SUSPENDED_SLA",
                    entity_type="USER",
                    entity_id=user.id,
                    details={
                        "incident_id": inc.id,
                        "case_number": inc.case_number,
                        "risk_score": inc.risk_score,
                        "reason": "Critical threat incident unacknowledged after 30 minutes SLA"
                    }
                )
                db.add(audit)
                inc.summary = (inc.summary or "") + f" [AUTO-ACTION: User suspended at {datetime.utcnow()} due to 30-min SLA breach]"
                db.commit()
                logger.warning(f"AUTO-SUSPENDED user {user.id} due to unacked Critical incident {inc.case_number}")

    except Exception as e:
        logger.error(f"Error in check_and_apply_auto_suspensions: {e}")
        db.rollback()
    finally:
        db.close()
```

Register this job in `backend/app/services/scheduler.py`:

```python
from app.services.auto_suspension_worker import check_and_apply_auto_suspensions

# Inside start_scheduler():
scheduler.add_job(
    check_and_apply_auto_suspensions,
    "interval",
    seconds=60,
    id="auto_suspension_checker",
    replace_existing=True
)
```

---

### Task 3: Pytest for Alert Dispatch & Auto-Suspension Rules (`backend/tests/test_alert_dispatch.py`)

Create `backend/tests/test_alert_dispatch.py`:

```python
"""
backend/tests/test_alert_dispatch.py
Unit tests verifying M6 alert dispatch and auto-incident rules.
"""
import pytest
from app.services.alert_dispatcher import dispatch_alert
from app.models.alert import Alert
from app.models.incident import IncidentCase


def test_dispatch_rules_low(db_session):
    # Score 30 (< 40) -> No alert created
    alert = dispatch_alert(db_session, user_id=101, display_score=30, risk_band="LOW")
    assert alert is None


def test_dispatch_rules_medium(db_session):
    # Score 55 (40..59) -> Alert created with Slack only, NO incident
    alert = dispatch_alert(db_session, user_id=102, display_score=55, risk_band="MEDIUM")
    assert alert is not None
    assert alert.severity == "MEDIUM"
    assert "slack" in alert.channels_sent
    assert "email" not in alert.channels_sent

    # No incident case created
    inc = db_session.query(IncidentCase).filter(IncidentCase.user_id == 102).first()
    assert inc is None


def test_dispatch_rules_high_creates_incident(db_session):
    # Score 72 (60..79) -> Alert with Email + Slack AND auto incident case
    alert = dispatch_alert(db_session, user_id=103, display_score=72, risk_band="HIGH")
    assert alert is not None
    assert "email" in alert.channels_sent
    assert "slack" in alert.channels_sent

    inc = db_session.query(IncidentCase).filter(IncidentCase.user_id == 103).first()
    assert inc is not None
    assert inc.severity == "HIGH"
    assert inc.risk_score == 72
```

---

## ⚙️ Shared / Pipeline Wiring: Router Registration

Ensure both `risk` and `users` routers are included in `backend/app/api/v1/router.py`:

```python
# backend/app/api/v1/router.py
from fastapi import APIRouter
from app.api.v1.endpoints.risk import router as risk_router
from app.api.v1.endpoints.users import router as users_router

api_router = APIRouter()
api_router.include_router(risk_router)
api_router.include_router(users_router)
```

---

## 🏁 Day 7 Verification & Deliverables Checklist

| Track | Task | Acceptance Criteria |
|---|---|---|
| **M** | `sigmoid_transform(0.863)` | Returns $\approx 0.974$ ($\pm 0.005$) |
| **M** | `to_display_score(0.974)` | Returns integer `97` |
| **M** | `classify_band(97)` | Returns `CRITICAL` |
| **M** | `shap_explainer.py` | `explain_isolation_forest()` returns top-5 features with `shap_value` and `direction` |
| **M** | LSTM SHAP averaging | `explain_lstm()` averages SHAP values across 10 timesteps and returns top-5 features |
| **K** | `PUT /api/v1/risk/weights` | Validates sum=1.0 (rejects with 400 if sum != 1.0), logs to `audit_log` |
| **K** | `GET /risk/scores/{user_id}/trend` | Returns time-series of past scores for user |
| **K** | `PUT /users/{id}/suspend` | Sets `is_suspended=True`, timestamps, and writes to `audit_log` |
| **K** | `PUT /users/{id}/reinstate` | Sets `is_suspended=False` and writes to `audit_log` |
| **H** | Auto-Incident Creation | `dispatch_alert()` creates row in `incident_cases` for risk $\ge 60$ |
| **H** | 30-min Auto-Suspension | Unacknowledged Critical incident at T+30 min auto-suspends user |
| **H** | `test_alert_dispatch.py` | Pytest passes for score thresholds (<40, 40–59, 60–79, 80+) |
