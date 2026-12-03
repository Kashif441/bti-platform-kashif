# BTI Platform - Architecture Reference

Detailed system architecture. See `CLAUDE.md` Section 5 for the high-level overview.

---

## 1. System Overview

BTI Platform is a multi-container, event-driven threat detection system. The core
processing model is asynchronous: the FastAPI backend receives events and immediately
publishes them to RabbitMQ. The ML pipeline runs in a separate worker container so
the HTTP layer never blocks on inference.

```
[Windows Endpoint - Electron Agent]
       │
       │  POST /api/v1/ingestion/events
       │  (hourly heartbeat, JSON body, 13 CERT features)
       │  Auth: Agent token (agent_tokens table)
       ▼
[FastAPI Backend - bti_backend :8000]
       │
       │  publish → "raw_events" queue
       ▼
[RabbitMQ - bti_rabbitmq :5672]
       │
       │  consume (bti_worker)
       ▼
[ML Pipeline Worker - pipeline_worker.py]
       │
       ├──► XGBoost inference (xgboost_service.py)         ─┐
       ├──► LSTM Autoencoder inference (lstm_service.py)    ├─► Signal A = 0.9×LSTM + 0.1×XGB
       ├──► Isolation Forest (isolation_forest_service.py)  ─┘ (supplemental)
       │
       ├──► Baseline deviation (baseline_service.py)        → Signal B
       ├──► Context indicators (after-hours, USB, execs)    → Signal C
       ├──► Asset tier lookup (asset_service.py)            → Signal D
       │
       ▼
  Risk Engine (risk_engine.py):
  R_raw = 0.40×A + 0.35×B + 0.15×C + 0.10×D
  R = sigmoid(R_raw)
  Band: LOW | MEDIUM | HIGH | CRITICAL
       │
       ├──► SHAP explanation (shap_explainer.py)
       ├──► MITRE ATT&CK mapping (mitre_mapper.py)
       ├──► Alert dispatch if HIGH/CRITICAL (alert_dispatcher.py)
       │      └──► SMTP email + Slack webhook + dashboard
       ├──► Incident creation if CRITICAL (incident_service.py)
       └──► Audit log - always (audit_service.py)

[APScheduler - bti_scheduler]
       ├──► Nightly 00:00 UTC: recompute all user baselines
       └──► Every 60s: SLA escalation
              └──► Auto-suspend user if CRITICAL alert unacked >30 min

[React Frontend - :5173]
       └──► Axios + JWT Bearer → FastAPI REST API
```

---

## 2. Container Architecture

```
docker-compose.yml
├── bti_postgres    (postgres:15 + TimescaleDB)  :5433
│   └── Stores all application data
│
├── bti_rabbitmq    (rabbitmq:3-management)       :5672 (AMQP), :15672 (UI)
│   └── Event queue between backend and worker
│
├── bti_redis       (redis:7)                     :6379
│   └── JWT session cache, rate limiting
│
├── bti_minio       (minio/minio)                 :9000 (API), :9001 (Console)
│   └── File evidence vault (M9)
│
├── bti_pgadmin     (pgadmin4)                    :5050
│   └── Database administration UI
│
├── bti_backend     (./backend)                   :8000
│   └── FastAPI REST API, ML model init at startup
│
├── bti_worker      (./backend)                   (no exposed port)
│   └── RabbitMQ consumer, runs ML pipeline
│
└── bti_scheduler   (./backend)                   (no exposed port)
    └── APScheduler jobs (baseline recompute, SLA escalation)
```

**Important (Windows dev):** Volume mounts do NOT auto-reload on Windows.
Always use `docker cp` + `docker restart` after code changes.

---

## 3. Database Schema

### Core Tables

| Model | Table | Key Columns | Notes |
|-------|-------|-------------|-------|
| `user.py` | `users` | id, email, role, department_id, hashed_password, is_active, is_suspended | 6 roles |
| `user.py` | `departments` | id, name, hod_id | Organizational unit |
| `event.py` | `normalized_events` | id, user_id, timestamp, event_type, source, detail (JSONB) | Unified event store |
| `raw_event.py` | `raw_events` | id, user_id, 13 CERT columns, timestamp | Raw CERT feature data |
| `baseline.py` | `user_baselines` | id, user_id, metric, mean, std, computed_at | 14-day rolling window |
| `anomaly.py` | `anomaly_scores` | id, user_id, event_id, xgb_score, lstm_score, fused_score, if_score | Signal A |
| `risk.py` | `risk_scores` | id, user_id, signal_a/b/c/d, composite, band, is_synthetic | Signal fusion output |
| `alert.py` | `alerts` | id, user_id, risk_band, message, ack_status, created_at | M6 |
| `alert.py` | `alert_channel_logs` | id, alert_id, channel, status, sent_at | Per-channel dispatch record |
| `incident.py` | `incident_cases` | id, user_id, analyst_id, severity, status, mitre_ttps (ARRAY), created_at | SOC cases |
| `audit.py` | `audit_logs` | id, action, actor_id, target_id, detail (JSONB), timestamp | Immutable |
| `asset.py` | `asset_registry` | id, asset_name, tier, department_id, description | Crown Jewel (TIER1–4) |
| `explain.py` | `event_explanations` | id, event_id, shap_values (JSONB), top_features (JSONB), model_type | M5 |
| `storage.py` | `storage_entries` | id, user_id, file_key, bucket, filename, metadata (JSONB) | M9 vault |
| `storage_backup_log.py` | `storage_backup_logs` | id, entry_id, backup_status, timestamp | M9 backup tracking |
| `connector.py` | `connector_configs` | id, type, config_encrypted, is_active, department_id | Third-party integrations |
| `feedback.py` | `analyst_feedback` | id, analyst_id, event_id, feedback_type, notes | Analyst input on detections |
| `retrain_log.py` | `retrain_logs` | id, triggered_by, status, metrics (JSONB), timestamp | Model retrain history |
| `agent_token.py` | `agent_tokens` | id, device_id, token_hash, user_id, created_at | Electron agent auth |

### Migration History
Alembic versions `001–020` in `backend/alembic/versions/`
- 001: users + departments
- 002: audit log
- 004: raw/normalized events
- 006: user baselines
- 007: incident cases
- 008: anomaly scores + acknowledged alert status
- 009: alerts
- 010: risk scores
- 011: event explanations
- 012: analyst feedback
- 013: storage backup + extras
- 014: asset registry + users fix
- 015: recovery requests
- 016: security improvements
- 017: merge heads
- 018: remove hod from enum
- 019: nullable hashed password
- 020: agent tokens

---

## 4. ML Pipeline Detail

### Signal Computation

```
Signal A - ML Anomaly Score:
  Input: 13 CERT features (standardized)

  XGBoost path:
    features → xgb_scaler → XGBClassifier.predict_proba → P(threat) ∈ [0,1]

  LSTM path (requires ≥10 days of history):
    10-day feature sequence → lstm_scaler → LSTM Autoencoder → reconstruction_error
    score = min(reconstruction_error / lstm_threshold, 1.0) ∈ [0,1]

  Fusion:
    A = 0.9 × lstm_score + 0.1 × xgb_score   (when LSTM available)
    A = xgb_score                              (fallback: <10 days history)

Signal B - Baseline Deviation:
  14-day rolling mean/std per user per CERT feature
  deviation = Σ |feature_i - mean_i| / std_i  (z-score sum, normalized)
  B = sigmoid(deviation / 13) ∈ [0, 1]

Signal C - Context Indicators (rule-based):
  after_hrs_ratio > 0.5  → +0.3
  device_events > 0      → +0.2
  exe_file_count > 10    → +0.2
  emails_after_hours > 5 → +0.3
  C = min(sum, 1.0) ∈ [0, 1]

Signal D - Asset Tier:
  TIER1: 1.0  |  TIER2: 0.75  |  TIER3: 0.5  |  TIER4: 0.25  |  None: 0.0

Risk Score:
  R_raw = 0.40×A + 0.35×B + 0.15×C + 0.10×D
  R = sigmoid(R_raw) ∈ [0, 1]

Risk Band:
  LOW      < 0.30
  MEDIUM   0.30 – 0.60
  HIGH     0.60 – 0.85
  CRITICAL > 0.85
```

---

## 5. Authentication Flow

```
Step 1 - Initial Login:
  POST /api/v1/auth/login  {email, password}
  → verify bcrypt password hash
  → if TOTP enrolled:
      return {requires_totp: true, temp_token: <short-lived JWT>}
  → else:
      return {access_token: <JWT>, refresh_token: <JWT>}

Step 2 - TOTP Verification (if enrolled):
  POST /api/v1/auth/totp/verify  {temp_token, totp_code}
  → verify TOTP code via pyotp (totp_service.py)
  → return {access_token: <JWT>, refresh_token: <JWT>}

Step 3 - Authenticated Requests:
  GET/POST/etc /api/v1/...
  Authorization: Bearer <access_token>
  → JWT middleware verifies signature + expiry (JWT_SECRET_KEY)
  → Injects current_user into route handler
  → Role dependency checked per endpoint

Step 4 - Token Refresh:
  POST /api/v1/auth/refresh  {refresh_token}
  → validate refresh token
  → return new {access_token}
```

---

## 6. Frontend Architecture

```
src/main.jsx  →  src/App.jsx
                      │
          ┌───────────┴───────────┐
          │                       │
    Public Routes           Protected Routes (require JWT)
    /                       /dashboard        (analyst+)
    /login                  /alerts           (analyst+)
    /set-password           /incidents        (analyst+)
    /set-security-questions /incidents/:id    (analyst+)
    /totp-setup             /hunt             (analyst+)
    /security-challenge     /users            (analyst+)
    /reset-totp             /storage          (all)
                            /file-scan-history(all)
                            /profile          (all)
                            /heatmap          (team_lead+)
                            /assets           (manager+)
                            /connectors       (manager+)
                            /audit            (manager+)
                            /settings         (hod+)
                            /user-management  (admin)
                            /reports          (?)
                            /agent-download   (?)

API layer: src/api/client.js
  - Axios instance, baseURL = http://localhost:8000
  - Request interceptor: attaches Authorization: Bearer <token>
  - Response interceptor: 401 → redirect to /login
```

---

## 7. Electron Agent Architecture

```
electron-agent/main.js (Electron 28 main process)
  │
  ├── Windows Event Log polling (PowerShell)
  │     └── Collects login_count, logoff_count, after_hours_logins
  │
  ├── File system monitoring (chokidar)
  │     └── Watches Downloads/, Desktop/, Documents/
  │     └── Collects file_ops_count, exe_file_count
  │
  ├── USB polling (Win32_LogicalDisk via WMI, every 3s)
  │     └── Collects device_events
  │
  ├── HTTP activity monitoring
  │     └── Collects http_count, unique_urls
  │
  ├── Gmail subprocess (Python, every 5 min)
  │     └── Collects emails_sent, emails_after_hours, avg_attachments
  │
  └── Hourly heartbeat
        └── POST /api/v1/ingestion/events
              {device_id, user_id, 13 CERT features, timestamp}
              Auth: agent_token from agent_tokens table
```

---

*Last updated: 2026-11-16 | Approved by: Abdul Moueed*
