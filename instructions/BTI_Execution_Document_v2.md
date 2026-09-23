# BEHAVIORAL THREAT INTELLIGENCE (BTI)
## Engineering Execution Document — Version 2.0
**SME-Focused Risk, Threat and Detection Platform**
Prepared by: Product Management
For: Engineering Team (M. Kashif Saleem · Abdul Moueed Ahmad · Hamza Irshad)
Version 2.0 — September 2026

---

## 0. Purpose of This Document

This document translates the BTI Final Year Project proposal into a build-ready engineering specification. Every module is broken into concrete backend services, frontend screens, named REST endpoints, database tables, and an ordered task checklist.

**Changes from v1.0:** Fills missing M2/M3/M4/M4.2/M5 module specs (pages 11-20 were absent), adds Incident Case Management endpoints, automated account suspension, MITRE ATT&CK integration, analyst feedback loop, natural language query interface, and tools list corrections.

---

## 0.1 Module Owner Sprint Map

| Module | Name | Owner | Sprint |
|--------|------|-------|--------|
| Auth | Auth & RBAC | M. Kashif Saleem | Sprint 1 |
| M7 | Audit & Compliance Engine (foundational) | Hamza Irshad | Sprint 1 to 4 |
| M1 | Log Ingestion & Identity Monitor | M. Kashif Saleem | Sprint 1 |
| M1.1 | Internal Asset Intelligence Layer | M. Kashif Saleem | Sprint 1 |
| M2 | Behavioral Baseline Engine | M. Kashif Saleem | Sprint 2 |
| M3 | AI Anomaly Detection Core | Abdul Moueed Ahmad | Sprint 2 |
| M4 | Dynamic Risk Scoring Engine | Abdul Moueed Ahmad | Sprint 3 |
| M4.2 | Probabilistic Risk Interpretation | Abdul Moueed Ahmad | Sprint 3 |
| M5 | Explainable AI Interpreter (SHAP) | Abdul Moueed Ahmad | Sprint 3 |
| M6 | Smart Alert Hub | Hamza Irshad | Sprint 4 |
| M8 | Departmental Risk Heatmap | M. Kashif Saleem | Sprint 4 |
| M9 | Campus Secure Cloud Storage | Hamza Irshad + M. Kashif Saleem | Sprint 5 |
| — | Incident Case Management | All three | Sprint 4 |

---

## 1. Monorepo & Folder Structure

### 1.1 Top-Level Layout

```
bti-platform/
├── backend/
├── frontend/
├── electron-agent/
├── data/
├── ml/
├── infra/
├── docs/
├── docker-compose.yml
├── .env.example
└── README.md
```

### 1.2 backend/ (FastAPI)

```
backend/
├── app/
│   ├── main.py
│   ├── core/
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── security.py
│   │   └── rabbitmq.py
│   ├── models/
│   │   ├── user.py
│   │   ├── event.py
│   │   ├── asset.py
│   │   ├── baseline.py
│   │   ├── anomaly.py
│   │   ├── risk.py
│   │   ├── incident.py
│   │   ├── alert.py
│   │   ├── audit.py
│   │   └── storage.py
│   ├── schemas/
│   │   └── (one *_schema.py per model file)
│   ├── api/v1/
│   │   ├── router.py
│   │   └── endpoints/
│   │       ├── auth.py
│   │       ├── ingestion.py
│   │       ├── assets.py
│   │       ├── baseline.py
│   │       ├── anomaly.py
│   │       ├── risk.py
│   │       ├── explain.py
│   │       ├── incidents.py        ← NEW (missing in v1.0)
│   │       ├── alerts.py
│   │       ├── audit.py
│   │       ├── heatmap.py
│   │       ├── hunt.py             ← NEW (NL threat hunt)
│   │       └── storage.py
│   ├── services/
│   │   ├── ingestion_service.py
│   │   ├── asset_service.py
│   │   ├── baseline_service.py
│   │   ├── ml/
│   │   │   ├── isolation_forest_service.py
│   │   │   ├── lstm_service.py
│   │   │   ├── train_isolation_forest.py   ← offline only
│   │   │   └── train_lstm.py               ← offline only
│   │   ├── risk_engine.py
│   │   ├── shap_explainer.py
│   │   ├── mitre_mapper.py         ← NEW
│   │   ├── nlp_service.py          ← NEW (spaCy)
│   │   ├── incident_service.py     ← NEW
│   │   ├── alert_dispatcher.py
│   │   ├── audit_service.py
│   │   ├── heatmap_service.py
│   │   └── s3_service.py
│   ├── workers/
│   │   ├── log_consumer.py
│   │   ├── pipeline_worker.py
│   │   └── alert_escalation_worker.py
│   ├── ml_artifacts/
│   │   ├── isolation_forest.pkl
│   │   ├── scaler.pkl              ← NEW
│   │   ├── lstm_model.h5
│   │   └── lstm_threshold.json    ← NEW
│   └── tests/
├── alembic/
├── requirements.txt
└── Dockerfile
```

### 1.3 frontend/ (Next.js 14, App Router)

```
frontend/
├── app/
│   ├── (auth)/login/page.tsx
│   ├── dashboard/page.tsx
│   ├── users/[userId]/page.tsx
│   ├── incidents/page.tsx
│   ├── incidents/[incidentId]/page.tsx
│   ├── heatmap/page.tsx
│   ├── assets/page.tsx
│   ├── alerts/page.tsx
│   ├── audit/page.tsx
│   ├── hunt/page.tsx               ← NEW
│   └── storage/page.tsx
├── components/
│   ├── charts/
│   │   ├── RiskHeatmapGrid.tsx
│   │   ├── TrendLine.tsx
│   │   ├── AnomalyTimeline.tsx
│   │   └── SHAPWaterfallChart.tsx  ← NEW
│   ├── tables/
│   │   ├── EventsTable.tsx
│   │   └── AuditTable.tsx
│   └── layout/
│       ├── Sidebar.tsx
│       ├── TopNav.tsx
│       └── RoleGate.tsx
├── lib/
│   ├── api.ts
│   └── types.ts
└── package.json
```

### 1.4 electron-agent/ and data/

```
electron-agent/
├── main.js
├── watcher.js
├── uploader.js
├── preload.js
└── package.json

data/
├── cert_dataset/
└── synthetic_asset_simulator.py

ml/
├── notebooks/
└── evaluation/
```

---

## 2. Database Schema (PostgreSQL + TimescaleDB)

Create migrations in `backend/alembic/versions/` in the order listed. Time-series tables are TimescaleDB hypertables on their timestamp column.

| Table | Key Columns |
|-------|-------------|
| `users` | `id (PK)`, `full_name`, `email`, `department_id (FK)`, `role enum(analyst/manager/team_lead/hod/admin)`, `is_suspended bool default false`, `created_at` |
| `departments` | `id (PK)`, `name` |
| `asset_registry` | `id (PK)`, `resource_identifier`, `resource_type`, `sensitivity_tier (1-4)`, `d_score float`, `created_by`, `created_at` |
| `raw_events` | `id (PK)`, `source`, `payload jsonb`, `received_at` |
| `normalized_events` | `id (PK)`, `raw_event_id FK`, `user_id FK`, `event_type`, `resource_identifier`, `asset_tier FK`, `event_time (hypertable)`, `metadata jsonb` |
| `user_baselines` | `id (PK)`, `user_id FK`, `window_start`, `window_end`, `avg_login_hour`, `stddev_login_hour`, `avg_file_access_count`, `stddev_file_access`, `avg_session_duration_min`, `baseline_dimensions jsonb (all 50 values)`, `last_reset_at` |
| `anomaly_scores` | `id (PK)`, `event_id FK`, `model enum(isolation_forest/lstm)`, `score float 0-1`, `feature_vector jsonb`, `event_time (hypertable)` |
| `analyst_feedback` | `id (PK)`, `anomaly_score_id FK`, `analyst_id FK users`, `verdict enum(true_positive/false_positive)`, `notes`, `created_at` |
| `risk_scores` | `id (PK)`, `user_id FK`, `event_id FK`, `signal_a`, `signal_b`, `signal_c`, `signal_d`, `alpha`, `beta`, `gamma`, `delta`, `raw_score_r`, `probability_p`, `risk_band enum(low/medium/high/critical)`, `computed_at (hypertable)` |
| `incident_cases` | `id (PK)`, `user_id FK`, `triggering_risk_score_id FK`, `title`, `description`, `status enum(open/investigating/closed/false_positive)`, `assigned_to FK users`, `mitre_ttp_ids text[]`, `opened_at`, `closed_at` |
| `alerts` | `id (PK)`, `incident_case_id FK`, `channel enum(email/slack)`, `risk_score_id FK`, `sent_at`, `acknowledged_at`, `acknowledged_by FK users` |
| `audit_log` | `id (PK, insert-only)`, `actor`, `action`, `entity_type`, `entity_id`, `detail jsonb`, `created_at` — NO UPDATE/DELETE |
| `storage_backup_log` | `id (PK, insert-only)`, `user_id FK`, `file_name`, `department_id FK`, `action enum(backup/access/failed_access)`, `s3_key`, `created_at` |

**Relational rule:** `Users → Events → Anomalies → Risk Scores → Incident Cases`. Every `risk_scores` row must trace back to a `normalized_events` row.

**New vs v1.0:** `analyst_feedback`, `is_suspended` on users, `mitre_ttp_ids` on incident_cases, `risk_band` on risk_scores, `baseline_dimensions jsonb` with all 50 dimensions, `scaler.pkl` and `lstm_threshold.json` artifacts.

---

## 0.2 Authentication & RBAC (Build First — Sprint 1)

**Files:**
```
backend/app/core/security.py
backend/app/api/v1/endpoints/auth.py
backend/app/models/user.py
```

**Roles:**
- `analyst` — read events, anomalies, risk scores, raise incidents, submit feedback
- `manager` — analyst + acknowledge alerts, close incidents, suspend accounts
- `team_lead / hod` — manager + M9 restricted storage access
- `admin` — full access, asset registry, model weight tuning

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/auth/login` | Exchange email/password for JWT |
| POST | `/api/v1/auth/refresh` | Issue new access token |
| GET | `/api/v1/auth/me` | Return authenticated user profile |

```json
POST /api/v1/auth/login
Request:  { "email": "bilal@acme.com", "password": "********" }
Response: { "access_token": "eyJ...", "refresh_token": "eyJ...", "token_type": "bearer", "role": "manager" }

GET /api/v1/auth/me
Response: { "id": 12, "full_name": "Bilal Ahmed", "role": "manager", "department": "Finance", "is_suspended": false }
```

---

## M1 — Log Ingestion & Identity Monitor
**Owner: M. Kashif Saleem · Sprint 1**

**Files to create:**
```
backend/app/api/v1/endpoints/ingestion.py
backend/app/services/ingestion_service.py
backend/app/services/connectors/vpn_connector.py
backend/app/services/connectors/gitlab_connector.py
backend/app/services/connectors/gdrive_connector.py
backend/app/services/connectors/jira_connector.py
backend/app/services/connectors/slack_connector.py
backend/app/services/connectors/cert_dataset_loader.py
backend/app/workers/log_consumer.py
backend/app/models/event.py
backend/app/schemas/event_schema.py
frontend/app/settings/connectors/page.tsx
```

**Normalized event schema (all connectors output this):**
```json
{
  "user_id": 45,
  "source": "gitlab",
  "event_type": "push",
  "resource_identifier": "repo:core-api",
  "event_time": "2026-09-10T10:30:00Z",
  "metadata": { "commit_count": 3, "branch": "main" }
}
```

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/ingestion/logs/vpn` | Webhook for VPN events; pushes to RabbitMQ |
| POST | `/api/v1/ingestion/logs/gitlab` | Webhook for GitLab events |
| POST | `/api/v1/ingestion/logs/gdrive` | Webhook for Google Drive events |
| POST | `/api/v1/ingestion/logs/jira` | Webhook for Jira events |
| POST | `/api/v1/ingestion/logs/slack` | Webhook for Slack events |
| POST | `/api/v1/ingestion/upload` | Manual CSV/JSON fallback |
| POST | `/api/v1/ingestion/cert-dataset/import` | Admin-only CERT v4.2 bulk import |
| GET | `/api/v1/ingestion/status` | Connector health check |

```json
POST /api/v1/ingestion/logs/vpn
Request:  { "user_email": "ahmed@acme.com", "action": "login", "device_id": "DVC-102", "timestamp": "2026-09-10T09:00:00Z" }
Response: { "status": "queued", "raw_event_id": 88231 }

POST /api/v1/ingestion/upload
Request:  multipart/form-data: file=<events.csv>, source=<string>
Response: { "status": "processed", "rows_ingested": 1520, "rows_failed": 3 }

GET /api/v1/ingestion/status
Response: {
  "vpn":    { "last_event": "2026-09-10T10:59:00Z", "status": "healthy" },
  "gdrive": { "status": "degraded", "last_event": "2026-09-09T18:00:00Z" }
}
```

**Task checklist:**
- [ ] Step 1: Create `normalized_events` and `raw_events` tables via Alembic migration
- [ ] Step 2: Stand up RabbitMQ in `docker-compose.yml` with exchange `log_events` and per-source routing keys
- [ ] Step 3: Implement each connector as a thin webhook endpoint that validates shape, writes to `raw_events`, publishes to queue
- [ ] Step 4: Implement `ingestion_service.normalize_event()` in `log_consumer.py`
- [ ] Step 5: Implement `cert_dataset_loader.py` parsing `logon.csv`, `file.csv`, `http.csv`, `device.csv`, `email.csv`
- [ ] Step 6: Build manual upload endpoint with row-level validation
- [ ] Step 7: Build `/ingestion/status` and Connectors settings page
- [ ] Step 8: Write pytest for each connector's payload validation

---

## M1.1 — Internal Asset Intelligence Layer
**Owner: M. Kashif Saleem · Sprint 1**

**Files to create:**
```
backend/app/api/v1/endpoints/assets.py
backend/app/services/asset_service.py
backend/app/models/asset.py
backend/app/schemas/asset_schema.py
data/synthetic_asset_simulator.py
frontend/app/assets/page.tsx
```

| Tier | Examples | D-score |
|------|----------|---------|
| Tier 1 — Critical | Payroll DB, source code, customer PII | 1.0 |
| Tier 2 — Confidential | Project plans, HR records, financial reports | 0.7 |
| Tier 3 — Internal (default for unmatched) | Comms, wikis, shared drives | 0.4 |
| Tier 4 — Public | Docs, marketing materials | 0.1 |

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/assets/register` | Admin registers a resource and assigns tier |
| GET | `/api/v1/assets` | List all assets (`?tier=&resource_type=`) |
| GET | `/api/v1/assets/{asset_id}` | Fetch one entry |
| PUT | `/api/v1/assets/{asset_id}` | Update sensitivity tier |
| DELETE | `/api/v1/assets/{asset_id}` | Remove; unmatched events fall back to Tier 3 |
| POST | `/api/v1/assets/simulate` | Run synthetic simulator across all 4 tiers |

```json
POST /api/v1/assets/register
Request:  { "resource_identifier": "db:payroll", "resource_type": "db", "sensitivity_tier": 1 }
Response: { "id": 5, "resource_identifier": "db:payroll", "d_score": 1.0, "sensitivity_tier": 1 }
```

**Task checklist:**
- [ ] Step 1: Create `asset_registry` table
- [ ] Step 2: Implement `asset_service.enrich_event_with_tier()` called after normalization
- [ ] Step 3: Implement `resolve_or_default_tier()` returning Tier 3 for unmatched resources
- [ ] Step 4: Implement all CRUD endpoints
- [ ] Step 5: Build `synthetic_asset_simulator.py`
- [ ] Step 6: Build Asset Registry admin UI
- [ ] Step 7: Unit tests: Tier 1 → d_score=1.0; unmatched → d_score=0.4

---

## M2 — Behavioral Baseline Engine
**Owner: M. Kashif Saleem · Sprint 2**

Builds and maintains a dynamic profile of normal user behavior. Computes 50 behavioral dimensions using 14-day rolling windows. Produces **Signal B** (statistical deviation score) for M4.

**Files to create:**
```
backend/app/api/v1/endpoints/baseline.py
backend/app/services/baseline_service.py
backend/app/models/baseline.py
backend/app/schemas/baseline_schema.py
frontend/app/users/[userId]/page.tsx   (baseline section)
```

### 2.1 The 50 Behavioral Dimensions

Stored in `baseline_dimensions` JSONB column. Each dimension has an `avg_` and `stddev_` value.

**Identity & Session (10):**
1. `avg_login_hour` — mean hour-of-day at login
2. `stddev_login_hour`
3. `avg_session_duration_min`
4. `stddev_session_duration_min`
5. `avg_login_day_of_week` (0=Mon, 6=Sun)
6. `avg_failed_login_count` per day
7. `avg_password_reset_frequency` per 14-day window
8. `avg_new_device_logins` per 14-day window
9. `avg_geo_location_changes` per 14-day window
10. `avg_role_change_events` per 14-day window

**File & Data Access (12):**
11. `avg_file_access_count` per session
12. `stddev_file_access_count`
13. `avg_file_download_count` per session
14. `avg_file_upload_count` per session
15. `avg_download_volume_mb` per session
16. `avg_upload_volume_mb` per session
17. `avg_unique_file_types_accessed`
18. `avg_unique_directories_accessed`
19. `avg_bulk_file_ops_count` (>20 files in <5 min)
20. `avg_sensitive_dir_access_count` (Tier 1/2 dirs)
21. `avg_file_rename_move_events`
22. `avg_external_file_share_events`

**Network & VPN (6):**
23. `avg_vpn_connection_frequency` per day
24. `avg_vpn_session_duration_min`
25. `avg_data_transfer_out_mb` per session
26. `avg_data_transfer_in_mb` per session
27. `avg_remote_desktop_events`
28. `avg_api_call_frequency` per session

**Collaboration Tools (8):**
29. `avg_gitlab_push_frequency` per day
30. `avg_gitlab_repos_accessed`
31. `avg_gitlab_branch_switches`
32. `avg_jira_ticket_creation_rate` per day
33. `avg_jira_permission_change_events`
34. `avg_slack_message_frequency` per day
35. `avg_slack_file_shares`
36. `avg_slack_dm_to_channel_ratio`

**Email & Communication (4):**
37. `avg_email_external_recipient_count` per day
38. `avg_email_attachment_size_mb`
39. `avg_email_sent_per_day`
40. `avg_email_large_attachment_events` (>10 MB)

**Privilege & Admin (6):**
41. `avg_admin_panel_access_frequency`
42. `avg_privilege_escalation_attempts`
43. `avg_failed_permission_requests`
44. `avg_database_query_count` per session
45. `avg_database_rows_accessed`
46. `avg_access_to_inactive_resource_events` (unused >30 days)

**Temporal Patterns (4):**
47. `avg_off_hours_event_count` (outside 08:00-18:00)
48. `avg_weekend_event_count`
49. `avg_consecutive_sessions_without_break`
50. `avg_access_entropy` (Shannon entropy of resource access distribution)

### 2.2 Signal B Formula (Z-score)

```
z_i = (observed_value_i - avg_i) / (stddev_i + 0.001)
B = clip( mean(|z_i|) / 3.0, 0.0, 1.0 )
```

A mean absolute Z-score >= 3.0 maps to B = 1.0 (maximum deviation).

### 2.3 Cold Start Handling

When a user has fewer than 3 days of history:
- Use department-level aggregate baselines as a prior
- If no department baseline exists, use dataset-level priors from CERT v4.2
- Flag the event with `cold_start = true` in `normalized_events.metadata`
- Down-weight Signal B to `0.5 × computed_B` inside M4

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/baseline/{user_id}` | Fetch current baseline profile |
| POST | `/api/v1/baseline/{user_id}/reset` | Manual reset on role change |
| GET | `/api/v1/baseline/{user_id}/deviation` | Compute and return Signal B |
| GET | `/api/v1/baseline/status` | List users in cold-start state |

```json
GET /api/v1/baseline/45
Response: {
  "user_id": 45,
  "window_start": "2026-08-28T00:00:00Z",
  "window_end": "2026-09-11T00:00:00Z",
  "avg_login_hour": 9.2,
  "stddev_login_hour": 0.8,
  "avg_file_access_count": 10.5,
  "cold_start": false,
  "baseline_dimensions": { "...all 50 dimensions..." }
}

POST /api/v1/baseline/45/reset
Request:  { "reason": "User promoted to senior developer" }
Response: { "status": "reset", "new_window_start": "2026-09-12T00:00:00Z" }

GET /api/v1/baseline/45/deviation
Response: {
  "user_id": 45,
  "signal_b": 0.85,
  "top_deviating_dimensions": [
    { "dimension": "avg_file_access_count", "observed": 150, "expected": 10.5, "z_score": 66.9 },
    { "dimension": "avg_login_hour", "observed": 2.0, "expected": 9.2, "z_score": 9.0 }
  ]
}

GET /api/v1/baseline/status
Response: { "cold_start_users": [ { "user_id": 91, "days_of_history": 1 } ] }
```

**Task checklist:**
- [ ] Step 1: Create `user_baselines` table; use `baseline_dimensions` JSONB for extended dimensions
- [ ] Step 2: Implement `baseline_service.recompute_baseline(user_id)` — SQL rolling 14-day AVG + STDDEV
- [ ] Step 3: Schedule `recompute_baseline` as a nightly APScheduler job
- [ ] Step 4: Implement `compute_deviation(user_id, event)` returning Signal B in [0,1]
- [ ] Step 5: Implement cold-start detection and 0.5x down-weighting flag
- [ ] Step 6: Implement `/baseline/{user_id}/reset` with `write_audit()` call
- [ ] Step 7: Build baseline radar/bar chart in UBA frontend page
- [ ] Step 8: Unit test: login at 2 AM with `avg_login_hour=9` → Signal B > 0.7

---

## M3 — AI Anomaly Detection Core
**Owner: Abdul Moueed Ahmad · Sprint 2**

Two ML models trained **offline** on CERT Insider Threat Dataset v4.2. Runtime = **prediction-only mode**. Produces **Signal A**.

**Files to create:**
```
backend/app/api/v1/endpoints/anomaly.py
backend/app/services/ml/isolation_forest_service.py
backend/app/services/ml/lstm_service.py
backend/app/services/ml/train_isolation_forest.py   ← offline script only
backend/app/services/ml/train_lstm.py               ← offline script only
backend/app/models/anomaly.py
backend/app/schemas/anomaly_schema.py
backend/app/ml_artifacts/isolation_forest.pkl
backend/app/ml_artifacts/scaler.pkl
backend/app/ml_artifacts/lstm_model.h5
backend/app/ml_artifacts/lstm_threshold.json
ml/notebooks/M3_EDA_Feature_Engineering.ipynb
ml/evaluation/M3_precision_recall_report.md
```

### 3.1 Feature Vector (15 Dimensions — Isolation Forest)

Extracted per user per 30-minute tumbling session window:

| # | Feature | Derivation |
|---|---------|------------|
| 1 | `login_hour` | Hour of first event (0-23) |
| 2 | `is_off_hours` | 1 if hour < 8 or > 18 |
| 3 | `is_weekend` | 1 if day_of_week in [5,6] |
| 4 | `is_new_device` | 1 if device not seen in last 30 days |
| 5 | `file_access_count` | Count of file_access events in window |
| 6 | `download_count` | Count of download events |
| 7 | `download_volume_mb` | Total MB downloaded |
| 8 | `unique_directories` | Distinct directories accessed |
| 9 | `session_duration_min` | Window duration in minutes |
| 10 | `asset_tier_max` | Max sensitivity tier touched in window |
| 11 | `bulk_op_flag` | 1 if >20 files in <5 min |
| 12 | `external_share_count` | External file shares in window |
| 13 | `failed_login_count` | Failed logins preceding session |
| 14 | `privilege_escalation_flag` | 1 if any privilege escalation event |
| 15 | `access_entropy` | Shannon entropy of resource IDs accessed |

**Normalization:** `sklearn.preprocessing.StandardScaler` fitted on CERT v4.2, saved to `scaler.pkl`.

### 3.2 Isolation Forest — Training Script

```python
# train_isolation_forest.py (run offline — NOT a web endpoint)
# 1. Load CERT v4.2 CSVs from data/cert_dataset/
# 2. Build 15-dim feature vectors
# 3. Fit StandardScaler → save scaler.pkl
# 4. Train IsolationForest(n_estimators=200, contamination=0.05, random_state=42)
# 5. Evaluate on held-out CERT scenarios — target: precision > 0.80
# 6. Save model → isolation_forest.pkl
```

### 3.3 LSTM Architecture & Training

Input shape: `(batch, 10, 15)` — sliding window of last 10 events, 15 features each.

```
LSTM(128, return_sequences=True) → Dropout(0.2)
LSTM(64, return_sequences=False)  → Dropout(0.2)
Dense(32, relu) → Dense(15, linear)  ← autoencoder reconstruction
```

Training: MSE reconstruction loss. Anomaly threshold = 95th percentile of training reconstruction errors → saved to `lstm_threshold.json`. Evaluation target: AUROC > 0.85.

### 3.4 Inference Services

**`isolation_forest_service.py`:**
```python
# Singleton loaded at FastAPI startup via @app.on_event("startup")
# predict(feature_vector: dict) -> float [0.0, 1.0]
#   1. Scale input with scaler.pkl
#   2. model.decision_function() → raw score
#   3. Normalize to [0,1]: score = 1 - (raw - min) / (max - min)
#   4. Return (higher = more anomalous)
```

**`lstm_service.py`:**
```python
# Singleton loaded at FastAPI startup
# Maintains per-user sequence buffer: deque of last 10 events (stored in Redis)
# predict_sequence(sequence: List[dict]) -> float [0.0, 1.0]
#   1. Build (1, 10, 15) tensor
#   2. model.predict() → reconstruction
#   3. mse = mean_squared_error(input, reconstruction)
#   4. score = clip(mse / threshold, 0.0, 1.0)
```

**Signal A fusion:**
```
A = max(isolation_forest_score, lstm_score)
```
Using `max` (not average) ensures either model alone can trigger detection.

### 3.5 Analyst Feedback Loop

Analysts flag predictions as true/false positive → stored in `analyst_feedback` → used to generate precision/recall reports.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/anomaly/predict` | Internal pipeline: run both models, return Signal A |
| GET | `/api/v1/anomaly/scores/{user_id}` | List scores (`?from=&to=&model=`) |
| GET | `/api/v1/anomaly/scores/{user_id}/timeline` | Time-series for UBA chart |
| POST | `/api/v1/anomaly/feedback` | Analyst submits true/false positive verdict |
| GET | `/api/v1/anomaly/feedback/report` | Precision/recall summary |

```json
POST /api/v1/anomaly/predict
Request: {
  "event_id": 9912,
  "user_id": 45,
  "feature_vector": {
    "login_hour": 2, "is_off_hours": 1, "is_weekend": 0,
    "is_new_device": 1, "file_access_count": 50, "download_count": 48,
    "download_volume_mb": 210, "unique_directories": 12,
    "session_duration_min": 22, "asset_tier_max": 1,
    "bulk_op_flag": 1, "external_share_count": 0,
    "failed_login_count": 0, "privilege_escalation_flag": 0,
    "access_entropy": 3.8
  },
  "event_sequence": [ "...last 10 event feature vectors..." ]
}
Response: {
  "event_id": 9912,
  "isolation_forest_score": 0.92,
  "lstm_score": 0.89,
  "signal_a": 0.92,
  "model_agreement": true
}

POST /api/v1/anomaly/feedback
Request:  { "anomaly_score_id": 201, "verdict": "true_positive", "notes": "Confirmed exfiltration." }
Response: { "status": "recorded", "analyst_feedback_id": 55 }

GET /api/v1/anomaly/feedback/report
Response: { "total_reviewed": 148, "true_positives": 119, "false_positives": 29, "precision": 0.804 }
```

**Task checklist:**
- [ ] Step 1: EDA notebook — validate all 15 features derivable from CERT v4.2 CSVs
- [ ] Step 2: Run `train_isolation_forest.py` offline; validate precision > 0.80; save `.pkl` + `scaler.pkl`
- [ ] Step 3: Run `train_lstm.py` offline; validate AUROC > 0.85; save `.h5` + `lstm_threshold.json`
- [ ] Step 4: Implement `isolation_forest_service.py` as startup singleton
- [ ] Step 5: Implement `lstm_service.py` as startup singleton; per-user deque buffer in Redis
- [ ] Step 6: Implement `POST /anomaly/predict` called by `pipeline_worker.py`
- [ ] Step 7: Implement `GET /anomaly/scores/{user_id}` and `/timeline`
- [ ] Step 8: Implement `POST /anomaly/feedback` and `GET /anomaly/feedback/report`
- [ ] Step 9: Model tests: scores in [0,1]; CERT malicious insider scenario → Signal A > 0.80
- [ ] Step 10: Regression test: `max(0.92, 0.89) == 0.92`

---

## M4 — Dynamic Risk Scoring Engine
**Owner: Abdul Moueed Ahmad · Sprint 3**

**Files to create:**
```
backend/app/api/v1/endpoints/risk.py
backend/app/services/risk_engine.py
backend/app/models/risk.py
backend/app/schemas/risk_schema.py
```

### 4.1 The Risk Formula

```
R = α·A + β·B + γ·C + δ·D

Signals:
  A = ML anomaly score    [0.0, 1.0]   from M3
  B = Baseline deviation  [0.0, 1.0]   from M2
  C = Contextual risk     [0.0, 1.0]   computed in M4 (see 4.2)
  D = Asset sensitivity   [0.1, 1.0]   from M1.1

Default weights (validated on CERT v4.2):
  α = 0.40, β = 0.30, γ = 0.20, δ = 0.10
  Constraint: α + β + γ + δ = 1.0

Worked example:
  A=0.92, B=0.85, C=0.70, D=1.0
  R = 0.40×0.92 + 0.30×0.85 + 0.20×0.70 + 0.10×1.0
  R = 0.368 + 0.255 + 0.140 + 0.100 = 0.863
```

### 4.2 Signal C — Contextual Risk Score

Computed entirely in M4 from binary contextual indicators:

| Indicator | Weight | Description |
|-----------|--------|-------------|
| `off_hours_access` | 0.35 | Login outside 08:00–18:00 |
| `new_device` | 0.25 | Device unseen in last 30 days |
| `unusual_location` | 0.20 | IP geolocation differs from last 5 sessions |
| `concurrent_session` | 0.10 | User authenticated on another device simultaneously |
| `high_failed_logins` | 0.10 | >3 failed logins in last 60 minutes |

```
C = sum(weight_i × indicator_i)    where indicator_i in {0, 1}
```

### 4.3 Risk Band Classification

| Score (R × 100) | Band | Color | Action |
|-----------------|------|-------|--------|
| 0–39 | Low | Green | Log only |
| 40–59 | Medium | Yellow | Flag for analyst review |
| 60–79 | High | Orange | Email alert + create incident |
| 80–100 | Critical | Red | Email + Slack + auto-suspension check |

### 4.4 Automated Account Suspension (NEW)

When `risk_band = "critical"` AND incident unacknowledged for 30 minutes:
- `pipeline_worker.py` calls `PUT /api/v1/users/{user_id}/suspend`
- Sets `users.is_suspended = true`
- Calls `write_audit(action="auto_suspended")`
- Sends email to user's manager

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/risk/compute` | Internal pipeline: compute R, P, risk_band |
| GET | `/api/v1/risk/scores/{user_id}` | List scores, newest first |
| GET | `/api/v1/risk/scores/{user_id}/latest` | Most recent score |
| GET | `/api/v1/risk/scores/{user_id}/trend` | Time-series for UBA chart |
| PUT | `/api/v1/risk/weights` | Admin: update α, β, γ, δ (must sum to 1.0) |
| GET | `/api/v1/risk/weights` | Current weight configuration |
| PUT | `/api/v1/users/{user_id}/suspend` | Suspend high-risk user |
| PUT | `/api/v1/users/{user_id}/reinstate` | Restore suspended user |

```json
POST /api/v1/risk/compute
Request: {
  "event_id": 9912, "user_id": 45,
  "signal_a": 0.92, "signal_b": 0.85, "signal_d": 1.0,
  "context_indicators": {
    "off_hours_access": 1, "new_device": 1,
    "unusual_location": 0, "concurrent_session": 0, "high_failed_logins": 0
  }
}
Response: {
  "risk_score_id": 3302,
  "signal_a": 0.92, "signal_b": 0.85, "signal_c": 0.60, "signal_d": 1.0,
  "raw_score_r": 0.863, "probability_p": 0.974,
  "display_score": 97, "risk_band": "critical",
  "weights": { "alpha": 0.4, "beta": 0.3, "gamma": 0.2, "delta": 0.1 }
}

PUT /api/v1/risk/weights
Request:  { "alpha": 0.5, "beta": 0.3, "gamma": 0.15, "delta": 0.05 }
Response: { "status": "updated", "sum_check": 1.0 }

PUT /api/v1/users/45/suspend
Request:  { "reason": "Auto-suspended: critical risk unacknowledged for 30 min" }
Response: { "user_id": 45, "is_suspended": true, "suspended_at": "2026-09-10T02:31:00Z" }

PUT /api/v1/users/45/reinstate
Request:  { "reason": "Analyst confirmed false positive" }
Response: { "user_id": 45, "is_suspended": false }
```

**Task checklist:**
- [ ] Step 1: Implement `risk_engine.compute_context_score(context_indicators)` → Signal C
- [ ] Step 2: Implement `risk_engine.fuse_signals(a, b, c, d)` → `raw_score_r`
- [ ] Step 3: Implement `risk_engine.classify_band(raw_score_r)` → risk band string
- [ ] Step 4: Implement `POST /risk/compute`
- [ ] Step 5: Implement `GET /risk/scores/{user_id}`, `/latest`, `/trend`
- [ ] Step 6: Implement `PUT /risk/weights` with sum=1.0 validation; write change to `audit_log`
- [ ] Step 7: Implement `PUT /users/{id}/suspend` and `/reinstate` with audit logging
- [ ] Step 8: Wire auto-suspension into `pipeline_worker.py` — 30-min APScheduler job on Critical scores
- [ ] Step 9: Regression tests: `fuse_signals(0.92, 0.85, 0.70, 1.0)` → 0.863 ±0.001
- [ ] Step 10: Weight validation test: alpha=0.6+beta=0.3+gamma=0.2+delta=0.1 (sum=1.2) → 400

---

## M4.2 — Probabilistic Risk Interpretation
**Owner: Abdul Moueed Ahmad · Sprint 3**

Converts raw score R to calibrated probability P via sigmoid. Lives in `risk_engine.py`.

```python
import math

def sigmoid_transform(raw_score_r: float, scale: float = 10.0, shift: float = 0.5) -> float:
    """Maps R in [0,1] to P in (0,1). P=0.5 at R=0.5, P~0.99 at R=1.0"""
    return 1.0 / (1.0 + math.exp(-scale * (raw_score_r - shift)))

def to_display_score(probability_p: float) -> int:
    """0-100 integer for dashboard display."""
    return round(probability_p * 100)
```

**Worked example:**
```
R = 0.863
P = 1 / (1 + e^(-10 × (0.863 - 0.5)))
P = 1 / (1 + e^(-3.63))
P ≈ 0.974
display_score = 97   (Critical)
```

Sigmoid parameters (`scale`, `shift`) tunable via `PUT /risk/weights` request body. Calibration target: P > 0.90 for confirmed CERT v4.2 insider threat scenarios.

---

## M5 — Explainable AI Interpreter (SHAP)
**Owner: Abdul Moueed Ahmad · Sprint 3**

Answers "Why was this user flagged?" Only triggered when `raw_score_r >= 0.60`.

**Files to create:**
```
backend/app/api/v1/endpoints/explain.py
backend/app/services/shap_explainer.py
backend/app/services/mitre_mapper.py
frontend/components/charts/SHAPWaterfallChart.tsx
```

### 5.1 SHAP Variant Selection — CRITICAL

> **Using the wrong SHAP variant produces incorrect explanations.**

| Model | SHAP Variant | Reason |
|-------|-------------|--------|
| Isolation Forest | `shap.TreeExplainer` | Tree-based ensemble — TreeSHAP gives exact values in polynomial time |
| LSTM Autoencoder | `shap.GradientExplainer` (preferred) or `shap.KernelExplainer` (fallback) | Deep model — GradientExplainer uses backpropagation attribution |

```python
# shap_explainer.py — initialized at startup alongside models
import shap

if_explainer   = shap.TreeExplainer(isolation_forest_model)
lstm_explainer = shap.GradientExplainer(lstm_model, background_data_tensor)
# background_data_tensor: 100 random normal sequences from CERT v4.2

def explain_isolation_forest(scaled_vector) -> dict:
    shap_values = if_explainer.shap_values(scaled_vector)
    return format_top5(feature_names, shap_values)

def explain_lstm(sequence_tensor) -> dict:
    shap_values = lstm_explainer.shap_values(sequence_tensor)
    mean_shap = shap_values.mean(axis=1)   # average across 10 timesteps
    return format_top5(feature_names, mean_shap)

def format_top5(feature_names, shap_values) -> dict:
    pairs = sorted(zip(feature_names, shap_values), key=lambda x: abs(x[1]), reverse=True)
    return {
        "top_reasons": [
            { "feature": f, "shap_value": round(v, 4),
              "direction": "increased_risk" if v > 0 else "reduced_risk" }
            for f, v in pairs[:5]
        ]
    }
```

### 5.2 Plain-Language Templates

```python
REASON_TEMPLATES = {
    "is_off_hours":        "User logged in outside normal working hours",
    "file_access_count":   "User accessed {observed} files vs normal {avg} per session",
    "is_new_device":       "Login from a device never seen before for this user",
    "download_volume_mb":  "Downloaded {observed} MB — {x}x above baseline of {avg} MB",
    "asset_tier_max":      "Activity involved a Tier {tier} Critical asset ({asset_name})",
    "bulk_op_flag":        "More than 20 files accessed in under 5 minutes",
    "access_entropy":      "Unusually erratic access pattern across unrelated resources",
    "privilege_escalation_flag": "Privilege escalation attempt detected in this session",
    "external_share_count": "Files shared externally outside the organization domain",
}
```

### 5.3 MITRE ATT&CK Static Mapping (NEW)

```python
# mitre_mapper.py — no API call, static lookup at runtime
FEATURE_TO_TTP = {
    "bulk_op_flag":              "T1005",      # Data from Local System
    "external_share_count":      "T1048",      # Exfiltration Over Alternative Protocol
    "download_volume_mb":        "T1030",      # Data Transfer Size Limits
    "is_new_device":             "T1078",      # Valid Accounts
    "privilege_escalation_flag": "T1078.003",  # Local Accounts
    "failed_login_count":        "T1110",      # Brute Force
    "is_off_hours":              "T1078",      # Valid Accounts off-hours
    "asset_tier_max":            "T1213",      # Data from Information Repositories
}
```

TTP IDs are written into `incident_cases.mitre_ttp_ids` on incident creation.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/explain/event` | Internal pipeline: compute + store SHAP explanation |
| GET | `/api/v1/explain/{risk_score_id}` | Fetch stored explanation (shown in alert + incident) |
| GET | `/api/v1/explain/{risk_score_id}/mitre` | Return MITRE ATT&CK TTP mapping |

```json
POST /api/v1/explain/event
Request:  { "risk_score_id": 3302, "event_id": 9912, "user_id": 45 }
Response: {
  "risk_score_id": 3302,
  "isolation_forest_explanation": {
    "top_reasons": [
      { "feature": "bulk_op_flag",       "shap_value": 0.312, "direction": "increased_risk" },
      { "feature": "is_off_hours",       "shap_value": 0.278, "direction": "increased_risk" },
      { "feature": "download_volume_mb", "shap_value": 0.201, "direction": "increased_risk" },
      { "feature": "is_new_device",      "shap_value": 0.189, "direction": "increased_risk" },
      { "feature": "asset_tier_max",     "shap_value": 0.156, "direction": "increased_risk" }
    ]
  },
  "lstm_explanation": { "top_reasons": [ "..." ] },
  "plain_language_summary": "Zara logged in at 2 AM from an unrecognised device and downloaded 210 MB of payroll data in bulk — 20x above her normal activity. Pattern matches credential theft followed by data exfiltration.",
  "mitre_ttps": [
    { "technique_id": "T1078", "technique_name": "Valid Accounts" },
    { "technique_id": "T1005", "technique_name": "Data from Local System" }
  ]
}

GET /api/v1/explain/3302/mitre
Response: {
  "mitre_ttps": [
    { "technique_id": "T1078", "technique_name": "Valid Accounts", "tactic": "Defense Evasion" },
    { "technique_id": "T1005", "technique_name": "Data from Local System", "tactic": "Collection" }
  ]
}
```

**Task checklist:**
- [ ] Step 1: Install `shap` library; confirm `TreeExplainer` works with `isolation_forest.pkl`
- [ ] Step 2: Implement `explain_isolation_forest()` using `shap.TreeExplainer`
- [ ] Step 3: Prepare background tensor (100 normal CERT v4.2 sequences); init `GradientExplainer`
- [ ] Step 4: Implement `explain_lstm()` — average SHAP values across 10 timesteps
- [ ] Step 5: Implement `format_top5()` and plain-language summary generator
- [ ] Step 6: Implement `mitre_mapper.map_to_ttps()` static lookup
- [ ] Step 7: Implement `POST /explain/event` — called by pipeline only for `raw_score_r >= 0.60`
- [ ] Step 8: Implement `GET /explain/{risk_score_id}` and `/mitre`
- [ ] Step 9: Build `SHAPWaterfallChart.tsx` — horizontal bar chart of top-5 SHAP features
- [ ] Step 10: Unit test: `bulk_op_flag=1` → SHAP value > 0 (direction sanity check)

---

## M5.1 — Natural Language Threat Hunt Interface (Scope-Limited)

> **Proposal scope says "natural-language query interface." This is implemented as a keyword-based structured search using spaCy — not a full LLM integration — to remain within FYP feasibility. Full LLM engine is marked as future work.**

**Files:**
```
backend/app/services/nlp_service.py   ← spaCy entity extraction + SQL builder
backend/app/api/v1/endpoints/hunt.py
frontend/app/hunt/page.tsx
```

spaCy (`en_core_web_sm`) extracts named entities (persons, dates, times) and verb phrases from analyst queries → mapped to SQL filters on `normalized_events`.

**Example:**
```
Query: "show all users who accessed payroll after midnight last week"
→ Extracted: resource=payroll, hour>=0 AND hour<6, date>=NOW()-7days
→ SQL applied to normalized_events
→ Results shown as behavioral timeline
```

---

## Incident Case Management (Cross-Cutting — Sprint 4)

**Was completely missing from v1.0.**

**Files to create:**
```
backend/app/api/v1/endpoints/incidents.py
backend/app/services/incident_service.py
backend/app/models/incident.py
backend/app/schemas/incident_schema.py
frontend/app/incidents/page.tsx
frontend/app/incidents/[incidentId]/page.tsx
```

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/incidents` | Create incident (auto by M6 for risk >= 60, or manual by analyst) |
| GET | `/api/v1/incidents` | List all (`?status=&assigned_to=&department=`) |
| GET | `/api/v1/incidents/{incident_id}` | Full detail: timeline, scores, SHAP, TTPs, audit trail |
| PUT | `/api/v1/incidents/{incident_id}/status` | Update status |
| PUT | `/api/v1/incidents/{incident_id}/assign` | Assign to analyst |
| POST | `/api/v1/incidents/{incident_id}/notes` | Add investigation notes |
| GET | `/api/v1/incidents/{incident_id}/export` | Export forensic PDF |

```json
POST /api/v1/incidents
Request: {
  "user_id": 45,
  "triggering_risk_score_id": 3302,
  "title": "Potential data exfiltration — Zara Ahmed (Finance)",
  "description": "User accessed payroll DB at 2 AM from unrecognised device and downloaded 210 MB."
}
Response: {
  "incident_id": 77,
  "status": "open",
  "opened_at": "2026-09-10T02:01:30Z",
  "mitre_ttp_ids": ["T1078", "T1005"]
}

GET /api/v1/incidents/77
Response: {
  "incident_id": 77,
  "user": { "id": 45, "full_name": "Zara Ahmed", "department": "Finance" },
  "status": "investigating",
  "risk_score": { "display_score": 97, "risk_band": "critical" },
  "shap_explanation": { "plain_language_summary": "..." },
  "mitre_ttps": ["T1078", "T1005"],
  "event_timeline": [ "...normalized events..." ],
  "audit_trail": [ "...audit_log entries..." ],
  "notes": []
}

PUT /api/v1/incidents/77/status
Request:  { "status": "closed", "resolution": "Confirmed. Account disabled. Evidence forwarded to legal." }
Response: { "incident_id": 77, "status": "closed", "closed_at": "2026-09-10T14:00:00Z" }

GET /api/v1/incidents/77/export
Response: Binary PDF stream — forensic case file
```

---

## M6 — Smart Alert Hub
**Owner: Hamza Irshad · Sprint 4**

**Files to create:**
```
backend/app/api/v1/endpoints/alerts.py
backend/app/services/alert_dispatcher.py
backend/app/workers/alert_escalation_worker.py
backend/app/models/alert.py
backend/app/schemas/alert_schema.py
frontend/app/alerts/page.tsx
```

**Alert dispatch rules:**

| Risk Band | Display Score | Actions |
|-----------|--------------|---------|
| Medium | 40–59 | Log + flag in analyst inbox |
| High | 60–79 | Email to analyst team + create incident |
| Critical | 80–100 | Email + Slack immediately + create incident + schedule 30-min auto-suspension check |

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/alerts/dispatch` | Called by pipeline_worker per risk band |
| GET | `/api/v1/alerts` | Inbox (`?status=&department=`) |
| GET | `/api/v1/alerts/{alert_id}` | Full alert with SHAP + timeline |
| POST | `/api/v1/alerts/{alert_id}/acknowledge` | Manager acknowledges, cancels escalation |
| POST | `/api/v1/alerts/escalate` | Internal: fired by escalation worker |

```json
POST /api/v1/alerts/{alert_id}/acknowledge
Request:  { "note": "Contacted Zara — confirmed legitimate late-night deployment." }
Response: { "alert_id": 201, "acknowledged_at": "2026-09-10T02:22:00Z", "acknowledged_by": "Bilal Ahmed" }
```

**Task checklist:**
- [ ] Step 1: Create `alerts` and `alert_channel_log` tables
- [ ] Step 2: Implement `send_email()` (smtplib) with HTML template
- [ ] Step 3: Implement `send_slack()` via requests.post() webhook
- [ ] Step 4: Implement `/alerts/dispatch` routing per risk band; create incident via `incident_service`
- [ ] Step 5: Build `alert_escalation_worker.py` (APScheduler every 60s)
- [ ] Step 6: Implement `/alerts/{id}/acknowledge` — cancel escalation, audit-log
- [ ] Step 7: Build alert inbox page polling `/alerts` every 15s

---

## M7 — Audit & Compliance Engine
**Owner: Hamza Irshad · Sprint 1 (foundational) → Sprint 4 (query/export)**

**Files to create:**
```
backend/app/api/v1/endpoints/audit.py
backend/app/services/audit_service.py
backend/app/models/audit.py
backend/app/schemas/audit_schema.py
frontend/app/audit/page.tsx
```

**DB enforcement (in Alembic migration):**
```sql
REVOKE UPDATE, DELETE ON audit_log FROM app_role;
GRANT INSERT, SELECT ON audit_log TO app_role;
```

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/audit/log` | Internal helper (also HTTP for Electron agent) |
| GET | `/api/v1/audit` | Query log (`?entity_type=&entity_id=&from=&to=`) |
| GET | `/api/v1/audit/{record_id}` | Single record |
| GET | `/api/v1/audit/export` | PDF or CSV export |

```json
POST /api/v1/audit/log
Request: {
  "actor": "system:isolation_forest",
  "action": "flagged",
  "entity_type": "user",
  "entity_id": 45,
  "detail": { "risk_score": 0.97, "risk_band": "critical" }
}

GET /api/v1/audit/export?format=pdf&from=2026-09-01&to=2026-09-10
Response: Binary PDF stream
```

**Task checklist:**
- [ ] Step 1: Create `audit_log` table; apply REVOKE/GRANT in same migration
- [ ] Step 2: Implement `audit_service.write_audit()` — every other module depends on this
- [ ] Step 3: Implement `GET /audit` with pagination
- [ ] Step 4: Implement PDF export (shared utility with M8) and CSV via `pandas.to_csv()`
- [ ] Step 5: Build read-only viewer restricted to `compliance_officer/admin`

---

## M8 — Departmental Risk Heatmap
**Owner: M. Kashif Saleem · Sprint 4**

**Files to create:**
```
backend/app/api/v1/endpoints/heatmap.py
backend/app/services/heatmap_service.py
frontend/app/heatmap/page.tsx
frontend/components/charts/RiskHeatmapGrid.tsx
```

**Color thresholds:** avg_risk_score < 40 → Green | 40–74 → Yellow | >= 75 → Red

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/v1/heatmap/departments` | AVG(risk_score) per department |
| GET | `/api/v1/heatmap/departments/{dept}/trend` | Time-series drill-down |
| GET | `/api/v1/heatmap/refresh` | Force recompute, bypass cache |

```json
GET /api/v1/heatmap/departments
Response: [
  { "department": "Development", "avg_risk_score": 18, "band": "low" },
  { "department": "Finance",     "avg_risk_score": 96, "band": "critical" }
]
```

**Task checklist:**
- [ ] Step 1: Implement `aggregate_by_department()` SQL
- [ ] Step 2: Cache result with Redis TTL (default 60s)
- [ ] Step 3: Build all 3 endpoints
- [ ] Step 4: Build `RiskHeatmapGrid.tsx` with Recharts green/yellow/red mapping
- [ ] Step 5: Add configurable refresh-interval to Executive Dashboard

---

## M9 — Campus Secure Cloud Storage
**Owner: Hamza Irshad (backend + S3) · M. Kashif Saleem (Electron) · Sprint 5**

**Files to create:**
```
electron-agent/main.js
electron-agent/watcher.js
electron-agent/uploader.js
backend/app/api/v1/endpoints/storage.py
backend/app/services/s3_service.py
backend/app/models/storage.py
backend/app/schemas/storage_schema.py
frontend/app/storage/page.tsx
```

**Master key rule:** AWS credentials live ONLY in backend `.env`. Never sent to frontend, never in DB, never logged.

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/storage/backup` | Electron agent posts file → backend streams to S3 |
| GET | `/api/v1/storage/browse` | Role-gated (team_lead/manager/hod) |
| GET | `/api/v1/storage/download/{file_id}` | Role-gated; returns presigned S3 URL |
| GET | `/api/v1/storage/audit-log` | Insert-only storage event log |

```json
POST /api/v1/storage/backup
Request:  multipart/form-data: file=<binary>, employee_name=Sara, department=HR, detected_at=2026-09-10T09:00:00Z
Response: { "status": "stored", "s3_key": "hr/2026-09-10/Employee_Contract.pdf" }

GET /api/v1/storage/download/hr%2F2026-09-10%2FEmployee_Contract.pdf
Response: { "download_url": "https://s3.amazonaws.com/...&X-Amz-Expires=300" }
```

**Task checklist:**
- [ ] Step 1: Provision private S3 bucket; create scoped IAM user
- [ ] Step 2: Store AWS credentials in `backend/.env`; wire into `config.py`
- [ ] Step 3: Implement `s3_service.py` (boto3): `upload_file()`, `list_files()`, `get_presigned_url()`
- [ ] Step 4: Build Electron consent screen (`main.js`) on first install
- [ ] Step 5: Implement `watcher.js` with chokidar on Downloads/Desktop/shared folders
- [ ] Step 6: Implement `uploader.js` posting file + metadata to `/storage/backup`
- [ ] Step 7: Implement `/storage/backup` — stream to S3, write audit log
- [ ] Step 8: Implement `require_role(['team_lead','manager','hod'])` dependency
- [ ] Step 9: Build restricted storage dashboard page
- [ ] Step 10: E2E test: Sara drops file → S3 within 5s → Bilal access logged immutably

---

## 3. End-to-End Event Pipeline

Every event flows through modules in this exact order via `pipeline_worker.py`:

```
1.  Connector (M1)        → raw_events → RabbitMQ
2.  log_consumer.py       → normalized_events
3.  asset_service (M1.1)  → enrich with asset_tier → Signal D
4.  baseline_service (M2) → compute_deviation()    → Signal B
5.  isolation_forest (M3) → predict()              → IF score
6.  lstm_service (M3)     → predict_sequence()     → LSTM score
7.                          Signal A = max(IF, LSTM)
8.  risk_engine (M4)      → compute_context_score()→ Signal C
9.  risk_engine (M4)      → fuse_signals(A,B,C,D)  → raw_score_r
10. risk_engine (M4.2)    → sigmoid()              → probability_p + display_score
11. IF raw_score_r >= 0.60: shap_explainer (M5) + mitre_mapper
12. IF risk_band >= "high": incident_service → create incident case
13. alert_dispatcher (M6) → email / Slack per thresholds
14. audit_service (M7)    → write_audit() for every state change
15. heatmap cache invalidated → M8 reflects new score on next poll
```

**Build order:**
- Sprint 1: Auth → M7 `write_audit()` → M1 → M1.1
- Sprint 2: M2 and M3 (parallel — independent signal producers)
- Sprint 3: M4 → M4.2 → M5
- Sprint 4: Incident Management → M6 → M8
- Sprint 5: M9

---

## 4. Environment Variables (.env.example)

```env
# Database
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_DB=bti
POSTGRES_USER=bti_app
POSTGRES_PASSWORD=changeme

# RabbitMQ
RABBITMQ_URL=amqp://guest:guest@localhost:5672/

# Redis (NEW — LSTM sequence buffers + heatmap cache)
REDIS_URL=redis://localhost:6379/0

# Auth
JWT_SECRET_KEY=changeme
JWT_ACCESS_TOKEN_EXPIRE_MINUTES=30
JWT_REFRESH_TOKEN_EXPIRE_DAYS=7

# M4 Risk Weights (overridable via PUT /risk/weights)
RISK_WEIGHT_ALPHA=0.4
RISK_WEIGHT_BETA=0.3
RISK_WEIGHT_GAMMA=0.2
RISK_WEIGHT_DELTA=0.1

# M4.2 Sigmoid Parameters (overridable via PUT /risk/weights)
SIGMOID_SCALE=10.0
SIGMOID_SHIFT=0.5

# M6 Alerting
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=alerts@bti.local
SMTP_PASSWORD=changeme
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
ALERT_ESCALATION_MINUTES=10
AUTO_SUSPEND_MINUTES=30

# M9 Secure Storage — backend only, NEVER exposed to frontend
AWS_ACCESS_KEY_ID=changeme
AWS_SECRET_ACCESS_KEY=changeme
AWS_BUCKET_NAME=bti-secure-storage
AWS_REGION=eu-west-1
```

---

## 5. Docker Compose Services

| Service | Purpose |
|---------|---------|
| `postgres` | `timescale/timescaledb:latest-pg15`, port 5432 |
| `rabbitmq` | `rabbitmq:3-management`, ports 5672 + 15672 |
| `redis` | `redis:7-alpine`, port 6379 (NEW) |
| `backend` | `uvicorn app.main:app --reload`, port 8000 |
| `frontend` | `next dev`, port 3000 |
| `worker` | Same backend image — `log_consumer.py` + `pipeline_worker.py` |
| `scheduler` | Same backend image — APScheduler for baseline recompute + alert escalation + auto-suspension |

---

## 6. Updated Tools & Technologies

The following were missing from the proposal's Section 9 tools table. Add them:

| Category | Tool | Used In |
|----------|------|---------|
| Caching | **Redis** | LSTM sequence buffers (M3); heatmap TTL cache (M8) |
| Scheduling | **APScheduler** | Nightly baseline recompute (M2); alert escalation (M6); auto-suspension (M4) |
| Explainability | **SHAP library** | TreeExplainer (M5-IF); GradientExplainer (M5-LSTM) |
| NLP | **spaCy** | Natural language threat hunt query parsing (M5.1) |
| Threat Intel | **MITRE ATT&CK static mapping** | TTP tagging on incidents (M5) |
| Time-Series DB | **TimescaleDB** | Hypertables for events/scores (M1/M3/M4) |
| PDF Generation | **ReportLab or WeasyPrint** | Audit export (M7); incident forensic PDF (Incident module) |

---

## 7. Testing Strategy

| Test File | Key Assertions |
|-----------|---------------|
| `test_ingestion.py` | Connector validation; `normalize_event()` output shape |
| `test_baseline.py` | 14-day SQL window; Z-score: 2 AM login with avg=9 → Signal B > 0.7 |
| `test_anomaly.py` | IF + LSTM return [0,1]; CERT malicious scenario → Signal A > 0.80; `max(0.92,0.89)==0.92` |
| `test_risk.py` | Formula regression: `fuse(0.92,0.85,0.70,1.0)` → 0.863; sigmoid: `sigmoid(0.863)` → ~0.974; weight sum=1.2 → 400 |
| `test_explain.py` | `bulk_op_flag=1` → SHAP value > 0 (direction sanity) |
| `test_incidents.py` | Lifecycle: open → investigating → closed |
| `test_alerts.py` | risk=85 → email + Slack; risk=65 → email only |
| `test_audit.py` | `write_audit()` inserts; UPDATE and DELETE rejected at DB level |

**Pipeline integration test:**
```
Publish one synthetic VPN event (off-hours, new device, Tier 1 asset)
Assert within 10 seconds:
  ✓ normalized_events row exists
  ✓ anomaly_scores row exists (signal_a > 0)
  ✓ risk_scores row exists (raw_score_r > 0)
  ✓ incident_cases row created
  ✓ audit_log row exists with action="flagged"
```

**M9 test:** Drop file in watched temp folder → `storage_backup_log` row + S3 object within 5s.

---

## 8. Definition of Done (per module)

- [ ] All endpoints return documented response shapes (verified via Postman collection in `docs/`)
- [ ] Alembic migration committed and applies cleanly with `alembic upgrade head`
- [ ] Every state-changing action calls `audit_service.write_audit()`
- [ ] Unit tests pass in CI
- [ ] Frontend page renders against live backend in docker-compose (not mocked data)
- [ ] Module owner demos end-to-end in weekly supervisor meeting
