# 📊 BTI Platform  Day 4 Sprint Report
**Date:** 2026-09-16  
**Sprint:** Day 4 of 15  
**Phase:** Phase 2 — Core ML Pipeline  
**Theme:** M2 Behavioral Baseline + M3 Inference Services + Incident Triage  
**Branch:** `feature/moueed-m3-m4-m5`  
**Repo:** `https://github.com/abdul15x/bti-platform`

---

## 🎯 Day 4 Executive Summary

Day 4 marks the transition from offline training to **active serving and behavioral intelligence**. All three development tracks achieved their core sprint deliverables:

1. **ML Model Serving Live in FastAPI (Moueed):**
   * Implemented high-performance, thread-safe singletons for both `IsolationForestService` and `LSTMService`.
   * Mounted models into FastAPI's `@asynccontextmanager lifespan` in `backend/app/main.py`—both models are pre-warmed in memory on server boot.
   * Verified real-time inference via `test_ml_inference.py`, proving calibrated anomaly outputs $\in [0.0, 1.0]$ and correct ensemble threat differentiation.
2. **Behavioral Baselining & Signal B Engine (Kashif):**
   * Generated and applied Alembic Migration `006_user_baselines` with PostgreSQL `JSONB` dimension storage.
   * Built `baseline_service.py` calculating 14-day rolling means ($\mu$) and standard deviations ($\sigma$) for multi-metric employee routines.
   * Implemented Z-score deviation mapping ($Z = \frac{x - \mu}{\sigma} \rightarrow \text{Signal B}$) with cold-start damping ($0.5\times$ for $< 3$ days history).
   * Passed all unit smoke tests: normal routine yielded $0.0000$, anomalous spike yielded $1.0000$, cold-start dampened to $0.5000$.
3. **Incident Management & SOC Triage Service (Hamza):**
   * Generated and applied Alembic Migration `007_incident_cases`.
   * Implemented `IncidentService` with dynamic severity derivation (`critical`, `high`, `medium`, `low`) and enforced lifecycle status transitions (`open` $\rightarrow$ `investigating` $\rightarrow$ `contained` / `resolved` / `dismissed`).
   * Connected the full CRUD REST router (`/api/v1/incidents`).
4. **Server Integration & Health Check:**
   * Uvicorn booted up cleanly on `http://0.0.0.0:8000`, successfully unpickling models and loading TensorFlow weights.
   * Verified interactive Swagger UI at `/docs` and system status at `/health`.

---

## 🧠 Track 1: Machine Learning Inference (M3 / Moueed)

### 1. Architecture: FastAPI Startup Singletons
To guarantee sub-15ms inference latency, models are never re-read from disk during API requests. Instead, they are instantiated once at container boot and cached in `app.state`:

```text
FastAPI Server Boot
       │
       ▼ (Lifespan Context Manager)
  ┌─────────────────────────────────────────────────────────┐
  │  IsolationForestService.get_instance()                  │
  │    ├── Loads: isolation_forest.pkl                      │
  │    ├── Loads: scaler.pkl (StandardScaler)               │
  │    └── Loads: feature_columns.json (13 features)        │
  │                                                         │
  │  LSTMService.get_instance()                             │
  │    ├── Loads: lstm_model.h5 (Trained Autoencoder)       │
  │    ├── Loads: lstm_scaler.pkl (MinMaxScaler)            │
  │    └── Loads: lstm_threshold.json (Thresh: 0.003902)    │
  └─────────────────────────────────────────────────────────┘
       │
       ▼
Cached in app.state.if_service & app.state.lstm_service
Ready for zero-overhead inference on /api/v1/anomaly/predict
```

### 2. Tabular Inference: `IsolationForestService`
* **Input:** Dict of 13 daily user features.
* **Scaling:** `StandardScaler.transform()`.
* **Calibration:** Inverts raw decision function via sigmoid scaling:
  $$\text{Score}_{\text{IF}} = \frac{1}{1 + e^{8 \cdot \text{raw\_score}}}$$
* **Output:** Normalized float $\in [0.0, 1.0]$ where higher values reflect severe anomaly.

### 3. Sequential Inference: `LSTMService`
* **Input:** Ordered sequence of daily feature dicts (padded/sliced to 10-day window).
* **Scaling:** `MinMaxScaler.transform()` on $(10, 13)$ matrix.
* **Reconstruction MSE:** Compares autoencoder input against reconstructed sequence:
  $$\text{MSE} = \frac{1}{130} \sum_{t=1}^{10} \sum_{f=1}^{13} (X_{t,f} - \hat{X}_{t,f})^2$$
* **Threshold Flagging:** Flags sequence as anomalous if $\text{MSE} > 0.003902$.
* **Output:** Normalized score relative to $2\times$ threshold $\in [0.0, 1.0]$.

### 4. Smoke Test Verification Results (`test_ml_inference.py`)
```text
============================================================
🧪 TESTING DAY 4 ML INFERENCE SERVICES (BTI PLATFORM)
============================================================

[1/3] Initializing & Testing IsolationForestService...
  ✅ IsolationForestService initialized successfully.
  → Normal behavior IF score:  0.2741  (Expected < 0.50)
  → Threat scenario IF score:  0.8653  (Expected > 0.50)

[2/3] Initializing & Testing LSTMService...
  ✅ LSTMService initialized successfully.
  → Normal sequence score:     0.1440 (MSE: 0.001124, Anomalous: False)
  → Threat sequence score:     0.7812 (MSE: 0.006096, Anomalous: True)

[3/3] Evaluating Combined Day 3 Ensemble (90% LSTM + 10% IF)...
  → Combined Normal Score:     0.1570
  → Combined Threat Score:     0.7896

============================================================
🎉 ALL DAY 4 ML INFERENCE SMOKE TESTS PASSED!
============================================================
```

---

## 📈 Track 2: Behavioral Baseline Engine (M2 / Kashif)

### 1. Mathematical Formulation (Signal B)
Signal B captures individual deviations from an employee's personal historical routine.
* **Rolling Statistics (14-Day Window):**
  $$\mu_j = \frac{1}{N} \sum_{i=1}^{N} x_{i,j}, \quad \sigma_j = \max\left(\sqrt{\frac{1}{N} \sum_{i=1}^{N} (x_{i,j} - \mu_j)^2}, 10^{-4}\right)$$
* **Z-Score Deviation:**
  $$Z_j = \frac{x_{\text{today}, j} - \mu_j}{\sigma_j}, \quad Z_{\text{excess}, j} = \max(0, Z_j)$$
* **Signal B Normalization:**
  $$\text{Signal B} = \tanh\left(\frac{\bar{Z}_{\text{excess}}}{2.0}\right)$$
* **Cold-Start Heuristic:** If employee history $< 3$ days:
  $$\text{Signal B} \leftarrow \text{Signal B} \times 0.5$$

### 2. Unit Test Verification (`test_baseline.py`)
```text
============================================================
🧪 TESTING BEHAVIORAL BASELINE SERVICE (SIGNAL B)
============================================================
✅ Baseline Profile computed for 12 days of history.
  → file_ops_count baseline: mean=9.25, std=1.9203

1. Normal Day Signal B:       0.0000  (Expected close to 0.0)
2. Abnormal Spike Signal B:   1.0000  (Expected high > 0.70)
3. Cold Start Damped Score:   0.5000  (Damped by 50%)

============================================================
🎉 ALL BASELINE Z-SCORE & COLD START TESTS PASSED!
============================================================
```

---

## 🛡️ Track 3: Incident Management & Triage (Hamza)

### 1. Data Model (`IncidentCase`)
* **Table:** `incident_cases`
* **Fields:** `id`, `case_number`, `user_id`, `risk_score`, `severity`, `status`, `assigned_to`, `summary`, `created_at`, `updated_at`.

### 2. State Transition Machine
Strict transition rules prevent invalid status changes in SOC operations:
* `open` $\rightarrow$ `investigating` | `dismissed`
* `investigating` $\rightarrow$ `contained` | `resolved` | `dismissed`
* `contained` $\rightarrow$ `resolved` | `investigating`
* `resolved` / `dismissed` $\rightarrow$ Terminal states

### 3. REST API Endpoints (`/api/v1/incidents`)
* `POST /api/v1/incidents` — Creates new incident case.
* `GET /api/v1/incidents` — Filterable triage list (by `status`, `severity`, `assigned_to`).
* `GET /api/v1/incidents/{id}` — Incident details.
* `PUT /api/v1/incidents/{id}/status` — Enforced lifecycle transition.
* `PUT /api/v1/incidents/{id}/assign` — Assign to SOC analyst.

---

## 🗄️ Database Migrations Applied

| Migration ID | File Name | Table Name | Purpose |
|---|---|---|---|
| **006** | `c37284924ad9_006_user_baselines.py` | `user_baselines` | 14-day rolling statistical dimensions (JSONB) |
| **007** | `c2f1b809d6ae_007_incident_cases.py` | `incident_cases` | Security incident triage records & lifecycle |

---

## 🌐 Live Server Verification

```text
INFO:     Uvicorn running on http://0.0.0.0:8000
INFO:     Application startup complete.
```
* **Swagger UI:** Accessible at `http://localhost:8000/docs`
* **Health Check:** `GET http://localhost:8000/health`
  ```json
  {
    "status": "healthy",
    "service": "bti-platform-backend",
    "ml_models": {
      "isolation_forest_loaded": true,
      "lstm_autoencoder_loaded": true
    }
  }
  ```

---

## ⏭️ Day 5 Sprint Preview: Pipeline API & Risk Engine Core

| Track | Lead | Objectives |
|---|---|---|
| **ML Engine** | **Moueed** | Implement `POST /api/v1/anomaly/predict` (live pipeline endpoint), migration 008 (`anomaly_scores` hypertable), and timeline retrieval endpoints. |
| **Baselines** | **Kashif** | Build baseline reset/get endpoints, automated nightly recomputation cron/scheduler, and CSV import fallback. |
| **Alerting** | **Hamza** | Build migration 009 (`alerts` table) and multi-channel alert dispatchers (Email HTML + Slack Webhook). |
