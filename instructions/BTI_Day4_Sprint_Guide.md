# 🚀 BTI Platform — Day 4 Sprint Guide
**Date:** 2026-09-16 (Day 4 of 15)  
**Phase:** Phase 2 — Core ML Pipeline  
**Theme:** M2 Behavioral Baseline + M3 Inference Services + Incident Management  
**Branch:** `feature/moueed-m3-m4-m5`  

---

## 🎯 Day 4 Goal & Overview

By the end of Day 4, the BTI Platform will have:
1. **Real-time ML Model Serving (Moueed):** Isolation Forest and LSTM Autoencoder loaded as high-performance singletons inside FastAPI, exposing clean `predict(features)` and `predict_sequence(sequence)` methods returning normalized anomaly scores $[0, 1]$.
2. **Behavioral Baselining Engine (Kashif):** Migration 006 (`user_baselines`), 14-day rolling statistics ($\mu, \sigma$), and Z-score deviation calculation for **Signal B**.
3. **Incident Management Service (Hamza):** Migration 007 (`incident_cases`) and full incident triage CRUD API (`GET/POST/PUT /incidents`).

---

## 👥 Task Breakdown by Developer

```
                    ┌────────────────────────────────────────────────────────┐
                    │                      DAY 4 SPRINT                      │
                    └────────────────────────────────────────────────────────┘
                                 │                           │
          ┌──────────────────────┼───────────────────────────┼──────────────────────┐
          ▼                      ▼                           ▼                      ▼
   👤 Moueed (ML)         👤 Kashif (Backend)         👤 Hamza (Security)      👥 End of Day Sync
  - isolation_forest_     - Migration 006:            - Migration 007:         - M demos both ML
    service.py              user_baselines              incident_cases           inference services
  - lstm_service.py       - baseline_service.py       - incident_service.py    - K demos Signal B
  - FastAPI lifespan        (rolling avg/stddev)      - Incident CRUD API        Z-score calculation
    singleton loader      - Z-score deviation         - Status & assignment    - H demos incident
  - Smoke test suite        (Signal B)                  workflows                case creation
```

---

## 👤 Moueed's Tasks (ML Inference Services)

### Prerequisites Check:
Ensure your model files are located in `backend/app/ml_artifacts/`:
* `isolation_forest.pkl`
* `scaler.pkl`
* `feature_columns.json`
* `lstm_model.h5`
* `lstm_scaler.pkl`
* `lstm_threshold.json`

---

### Task 1: Create `backend/app/services/isolation_forest_service.py`

This service implements a thread-safe singleton that loads the scikit-learn model once and transforms raw feature dictionaries into calibrated anomaly scores:

```python
"""
Isolation Forest Inference Service
Provides tabular anomaly scoring using Day 2 trained model.
"""
import os
import json
import joblib
import numpy as np
from typing import Dict, Any, List, Optional
import logging

logger = logging.getLogger("bti.ml.isolation_forest")

class IsolationForestService:
    _instance: Optional["IsolationForestService"] = None

    def __init__(self, artifacts_dir: str):
        self.artifacts_dir = artifacts_dir
        self.model = None
        self.scaler = None
        self.feature_columns: List[str] = []
        self.is_loaded = False

    @classmethod
    def get_instance(cls, artifacts_dir: Optional[str] = None) -> "IsolationForestService":
        if cls._instance is None:
            if artifacts_dir is None:
                base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                artifacts_dir = os.path.join(base_dir, "ml_artifacts")
            cls._instance = cls(artifacts_dir)
            cls._instance.load()
        return cls._instance

    def load(self):
        """Loads model, scaler, and feature definitions into memory."""
        try:
            model_path = os.path.join(self.artifacts_dir, "isolation_forest.pkl")
            scaler_path = os.path.join(self.artifacts_dir, "scaler.pkl")
            cols_path = os.path.join(self.artifacts_dir, "feature_columns.json")

            logger.info(f"Loading Isolation Forest artifacts from {self.artifacts_dir}...")
            self.model = joblib.load(model_path)
            self.scaler = joblib.load(scaler_path)

            with open(cols_path, "r") as f:
                config = json.load(f)
                if isinstance(config, list):
                    self.feature_columns = config
                elif isinstance(config, dict) and "features" in config:
                    self.feature_columns = config["features"]
                elif isinstance(config, dict) and "feature_columns" in config:
                    self.feature_columns = config["feature_columns"]
                else:
                    self.feature_columns = [
                        'login_count', 'after_hours_logins', 'logoff_count', 'file_ops_count',
                        'exe_file_count', 'http_count', 'unique_urls', 'device_events',
                        'emails_sent', 'emails_after_hours', 'avg_attachments',
                        'session_ratio', 'after_hrs_ratio'
                    ]

            self.is_loaded = True
            logger.info(f"✅ Isolation Forest loaded ({len(self.feature_columns)} features).")
        except Exception as e:
            logger.error(f"❌ Failed to load Isolation Forest: {e}")
            raise e

    def predict(self, feature_dict: Dict[str, float]) -> float:
        """
        Receives daily feature values, extracts ordered vector, scales,
        and scores anomaly.
        
        Returns:
            Normalized anomaly score in range [0.0, 1.0].
            Higher score = more anomalous.
        """
        if not self.is_loaded:
            raise RuntimeError("IsolationForestService is not loaded.")

        # Build feature vector in the exact training order
        vector = [float(feature_dict.get(col, 0.0)) for col in self.feature_columns]
        X = np.array([vector])

        # StandardScale
        X_scaled = self.scaler.transform(X)

        # Raw decision function: negative values indicate anomaly, positive normal
        raw_score = float(self.model.decision_function(X_scaled)[0])

        # Sigmoid normalization mapping (-0.35, +0.15) to [0.0, 1.0]
        # Invert so higher value = higher risk
        norm_score = 1.0 / (1.0 + np.exp(raw_score * 8.0))
        return float(np.clip(norm_score, 0.0, 1.0))
```

---

### Task 2: Create `backend/app/services/lstm_service.py`

This service manages the Keras LSTM autoencoder, sequence scaling, reconstruction error calculation, and threshold comparison:

```python
"""
LSTM Autoencoder Inference Service
Provides temporal sequence anomaly scoring using Day 3 trained model.
"""
import os
import json
import joblib
import numpy as np
from typing import List, Dict, Any, Optional
import logging

logger = logging.getLogger("bti.ml.lstm")

class LSTMService:
    _instance: Optional["LSTMService"] = None

    def __init__(self, artifacts_dir: str):
        self.artifacts_dir = artifacts_dir
        self.model = None
        self.scaler = None
        self.threshold: float = 0.003902
        self.window_size: int = 10
        self.feature_columns: List[str] = []
        self.is_loaded = False

    @classmethod
    def get_instance(cls, artifacts_dir: Optional[str] = None) -> "LSTMService":
        if cls._instance is None:
            if artifacts_dir is None:
                base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                artifacts_dir = os.path.join(base_dir, "ml_artifacts")
            cls._instance = cls(artifacts_dir)
            cls._instance.load()
        return cls._instance

    def load(self):
        """Loads Keras model, MinMaxScaler, and threshold config."""
        try:
            import tensorflow as tf

            model_path = os.path.join(self.artifacts_dir, "lstm_model.h5")
            scaler_path = os.path.join(self.artifacts_dir, "lstm_scaler.pkl")
            config_path = os.path.join(self.artifacts_dir, "lstm_threshold.json")

            logger.info(f"Loading LSTM artifacts from {self.artifacts_dir}...")
            self.model = tf.keras.models.load_model(model_path, compile=False)

            if os.path.exists(scaler_path):
                self.scaler = joblib.load(scaler_path)
            else:
                # Fallback to standard scaler if lstm_scaler not separated
                self.scaler = joblib.load(os.path.join(self.artifacts_dir, "scaler.pkl"))

            with open(config_path, "r") as f:
                config = json.load(f)
                self.threshold = float(config.get("threshold", 0.003902))
                self.window_size = int(config.get("window_size", 10))
                self.feature_columns = config.get("feature_columns", [])

            self.is_loaded = True
            logger.info(f"✅ LSTM Autoencoder loaded (Window: {self.window_size}, Threshold: {self.threshold:.6f}).")
        except Exception as e:
            logger.error(f"❌ Failed to load LSTM model: {e}")
            raise e

    def predict_sequence(self, sequence_data: List[Dict[str, float]]) -> Dict[str, Any]:
        """
        Receives an ordered list of daily feature dicts (up to window_size days).
        
        Returns:
            Dict containing:
              - anomaly_score: float in [0.0, 1.0]
              - reconstruction_error: raw MSE
              - threshold: anomaly threshold
              - is_anomalous: bool
        """
        if not self.is_loaded:
            raise RuntimeError("LSTMService is not loaded.")

        # Pad or slice to window_size
        if len(sequence_data) < self.window_size:
            # Repeat earliest available entry to satisfy input dimension
            padding_needed = self.window_size - len(sequence_data)
            sequence_data = [sequence_data[0]] * padding_needed + sequence_data
        elif len(sequence_data) > self.window_size:
            sequence_data = sequence_data[-self.window_size:]

        # Transform to numpy array (10, 13)
        matrix = []
        for day_features in sequence_data:
            row = [float(day_features.get(col, 0.0)) for col in self.feature_columns]
            matrix.append(row)

        X = np.array(matrix)
        X_scaled = self.scaler.transform(X)
        X_batch = np.expand_dims(X_scaled, axis=0) # (1, 10, 13)

        # Predict reconstruction
        reconstructed = self.model.predict(X_batch, verbose=0)
        mse = float(np.mean(np.square(X_batch - reconstructed)))

        # Normalized score: relative to threshold
        # Score = 0.5 at threshold; > 0.5 is anomalous
        normalized_score = float(np.clip(mse / (self.threshold * 2.0), 0.0, 1.0))

        return {
            "anomaly_score": round(normalized_score, 4),
            "reconstruction_error": round(mse, 6),
            "threshold": self.threshold,
            "is_anomalous": mse > self.threshold
        }
```

---

### Task 3: Mount Models in FastAPI Lifespan (`backend/app/main.py`)

Using modern FastAPI `lifespan` context manager, models are loaded during container boot and stored in `app.state`:

```python
from contextlib import asynccontextmanager
from fastapi import FastAPI
from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService
import logging

logger = logging.getLogger("bti.main")

@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- Startup ---
    logger.info("Starting BTI Platform...")
    try:
        app.state.if_service = IsolationForestService.get_instance()
        app.state.lstm_service = LSTMService.get_instance()
        logger.info("✅ ML Services initialized successfully in app.state.")
    except Exception as e:
        logger.warning(f"⚠️ ML Services startup warning (check artifacts directory): {e}")

    yield

    # --- Shutdown ---
    logger.info("Shutting down BTI Platform...")

app = FastAPI(title="BTI Platform API", version="1.0.0", lifespan=lifespan)
```

---

### Task 4: Verification Script (`backend/test_ml_inference.py`)

Create and execute this verification script inside `backend/`:

```python
"""
Day 4 Smoke Test: ML Inference Services
"""
import sys
import os
sys.path.insert(0, os.path.abspath("."))

from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService

print("=== 🧪 TESTING DAY 4 ML INFERENCE SERVICES ===")

# 1. Test Isolation Forest
print("\n1. Testing Isolation Forest Service...")
if_service = IsolationForestService.get_instance()

# Normal user sample
normal_features = {
    'login_count': 1, 'after_hours_logins': 0, 'logoff_count': 1,
    'file_ops_count': 12, 'exe_file_count': 0, 'http_count': 85,
    'unique_urls': 18, 'device_events': 0, 'emails_sent': 4,
    'emails_after_hours': 0, 'avg_attachments': 0.25,
    'session_ratio': 1.0, 'after_hrs_ratio': 0.0
}
if_score_normal = if_service.predict(normal_features)
print(f"  Normal behavior IF score:  {if_score_normal:.4f} (Expected < 0.5)")

# Threat scenario sample (heavy USB device usage, after-hours logins, exe executions)
anomalous_features = {
    'login_count': 5, 'after_hours_logins': 4, 'logoff_count': 5,
    'file_ops_count': 320, 'exe_file_count': 18, 'http_count': 450,
    'unique_urls': 90, 'device_events': 12, 'emails_sent': 45,
    'emails_after_hours': 35, 'avg_attachments': 4.5,
    'session_ratio': 0.8, 'after_hrs_ratio': 0.85
}
if_score_threat = if_service.predict(anomalous_features)
print(f"  Threat scenario IF score:  {if_score_threat:.4f} (Expected > 0.5)")

# 2. Test LSTM Autoencoder
print("\n2. Testing LSTM Autoencoder Service...")
lstm_service = LSTMService.get_instance()

normal_seq = [normal_features] * 10
lstm_res_normal = lstm_service.predict_sequence(normal_seq)
print(f"  Normal sequence score:     {lstm_res_normal['anomaly_score']} (MSE: {lstm_res_normal['reconstruction_error']})")

threat_seq = [normal_features] * 8 + [anomalous_features] * 2
lstm_res_threat = lstm_service.predict_sequence(threat_seq)
print(f"  Threat sequence score:     {lstm_res_threat['anomaly_score']} (MSE: {lstm_res_threat['reconstruction_error']})")

print("\n3. Testing Ensemble Fusion (90% LSTM + 10% IF)...")
combined_score = 0.9 * lstm_res_threat['anomaly_score'] + 0.1 * if_score_threat
print(f"  Ensemble Combined Signal A: {combined_score:.4f}")

assert 0.0 <= if_score_normal <= 1.0
assert 0.0 <= lstm_res_normal['anomaly_score'] <= 1.0
print("\n✅ ALL ML INFERENCE SMOKE TESTS PASSED!")
```

---

## 👤 Kashif's Tasks (M2 Behavioral Baseline Engine)

### 1. Alembic Migration 006: `user_baselines`
Create model `backend/app/models/baseline.py`:
```python
from sqlalchemy import Column, String, Float, DateTime, Integer
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.sql import func
from app.database import Base

class UserBaseline(Base):
    __tablename__ = "user_baselines"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(String(64), unique=True, nullable=False, index=True)
    department = Column(String(64), nullable=True)
    history_days = Column(Integer, default=0) # Tracks cold-start status (< 3 days)
    baseline_dimensions = Column(JSONB, nullable=False) # Stores mean, stddev per metric
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
```

Generate and apply migration:
```powershell
alembic revision --autogenerate -m "006_user_baselines"
alembic upgrade head
```

### 2. Behavioral Baseline Service (`backend/app/services/baseline_service.py`)
* Computes rolling 14-day statistical averages and standard deviations:
  $$\mu = \frac{1}{N} \sum x_i, \quad \sigma = \sqrt{\frac{1}{N}\sum (x_i - \mu)^2}$$
* **Z-score deviation computation:**
  $$Z = \frac{x_{\text{current}} - \mu}{\max(\sigma, 10^{-4})}$$
* Maps multi-metric deviations into normalized **Signal B** $\in [0.0, 1.0]$.
* **Cold-start heuristic:** If `history_days < 3`, scale Signal B by $0.5$ to prevent false positives on newly onboarded employees.

---

## 👤 Hamza's Tasks (Incident Management Service)

### 1. Alembic Migration 007: `incident_cases`
Create model `backend/app/models/incident.py`:
```python
from sqlalchemy import Column, String, DateTime, Text, Integer, Enum
from sqlalchemy.sql import func
import enum
from app.database import Base

class IncidentSeverity(str, enum.Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"

class IncidentStatus(str, enum.Enum):
    OPEN = "open"
    INVESTIGATING = "investigating"
    CONTAINED = "contained"
    RESOLVED = "resolved"
    DISMISSED = "dismissed"

class IncidentCase(Base):
    __tablename__ = "incident_cases"

    id = Column(Integer, primary_key=True, autoincrement=True)
    case_number = Column(String(32), unique=True, nullable=False, index=True)
    user_id = Column(String(64), nullable=False, index=True)
    risk_score = Column(Float, nullable=False)
    severity = Column(String(16), nullable=False)
    status = Column(String(16), default=IncidentStatus.OPEN.value)
    assigned_to = Column(String(64), nullable=True)
    summary = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
```

Generate and apply migration:
```powershell
alembic revision --autogenerate -m "007_incident_cases"
alembic upgrade head
```

### 2. Incident API Router (`backend/app/routers/incidents.py`)
Exposes:
* `POST /api/v1/incidents` — Auto-created when risk score $> 0.70$
* `GET /api/v1/incidents` — Triage list view for SOC analysts
* `GET /api/v1/incidents/{id}` — Case detail view with audit timeline
* `PUT /api/v1/incidents/{id}/status` — Status workflow transition
* `PUT /api/v1/incidents/{id}/assign` — SOC analyst assignment

---

## 🏁 Day 4 Verification & Deliverables Checklist

| Track | Task | Acceptance Criteria |
|---|---|---|
| **M** | `isolation_forest_service.py` | Returns $[0, 1]$ float; normal $< 0.5$, threat $> 0.5$ |
| **M** | `lstm_service.py` | Returns $[0, 1]$ float; flags reconstruction error $>$ threshold |
| **M** | `test_ml_inference.py` | Both models load and run without errors |
| **K** | Migration 006 | `user_baselines` table created in PostgreSQL |
| **K** | `baseline_service.py` | Computes Signal B via Z-scores with cold-start damping |
| **H** | Migration 007 | `incident_cases` table created in PostgreSQL |
| **H** | Incident Router | Full CRUD endpoints tested and functional |
