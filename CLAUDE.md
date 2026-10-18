# BTI Platform — CLAUDE.md

## Project Overview

**BTI (Behavioral Threat Intelligence)** is an SME-focused insider threat detection and response platform. It ingests behavioral telemetry from endpoints, runs three ML models trained on the CERT Insider Threat Dataset v4.2, fuses their outputs through a weighted risk engine, and delivers SOC-grade alerting and incident management — all self-hosted via Docker Compose.

## Architecture

```
Electron Agent (Windows endpoint)
  └── POST /api/v1/ingestion/events (hourly heartbeat, 13 CERT features)

FastAPI Backend (port 8000)
  └── publishes to RabbitMQ "raw_events" queue

RabbitMQ Worker (bti_worker container)
  └── pipeline_worker.py: XGB → LSTM → Fuse → Baseline → Risk → SHAP → Alert → Audit

APScheduler (bti_scheduler container)
  ├── Nightly 00:00 UTC: recompute all user baselines
  └── Every 60s: SLA escalation (auto-suspend after 30 min unacked CRITICAL)

PostgreSQL 15 + TimescaleDB  ←→  Redis (session cache)  ←→  MinIO (file vault)

React Frontend (port 5173) — role-based SPA
```

## Services (docker-compose.yml)

| Container | Image | Port |
|-----------|-------|------|
| `bti_postgres` | postgres:15 + TimescaleDB | 5433 |
| `bti_rabbitmq` | rabbitmq:3-management | 5672 / 15672 |
| `bti_redis` | redis:7 | 6379 |
| `bti_pgadmin` | pgadmin4 | 5050 |
| `bti_minio` | minio/minio | 9000 / 9001 |
| `bti_backend` | ./backend | 8000 |
| `bti_worker` | ./backend | — |
| `bti_scheduler` | ./backend | — |

## Backend (`backend/`)

- **Framework**: FastAPI 0.141 + Uvicorn, Python 3.11
- **Entry point**: `app/main.py` — app factory, ML model init at startup
- **Router**: `app/api/v1/router.py` — registers all route groups under `/api/v1`
- **Config**: `app/core/config.py` — Pydantic Settings for DB, Redis, RabbitMQ, JWT, risk weights, SMTP, MinIO

### API Modules

| Prefix | Purpose |
|--------|---------|
| `/auth` | JWT auth |
| `/ingestion` | M1 — receive endpoint events |
| `/assets` | M1.1 — Crown Jewel asset registry |
| `/baseline` | M2 — behavioral baseline compute |
| `/anomaly` | M3 — ML anomaly score retrieval |
| `/risk` | M4 — composite risk scores |
| `/explain` | M5 — SHAP explanation fetch |
| `/hunt` | M5.1 — NLP threat hunting |
| `/incidents` | SOC incident case management |
| `/alerts` | M6 — alert dispatch and ack |
| `/audit` | M7 — immutable audit trail |
| `/heatmap` | M8 — department risk heatmap |
| `/storage` | M9 — MinIO file evidence vault |
| `/users` | user management |
| `/usb` | USB activity events |
| `/connectors` | GitLab, Slack, Jira, GDrive, VPN, Gmail connectors |

### ML Pipeline (`app/services/` + `app/ml_artifacts/`)

Three models run in sequence for every ingested event:

1. **XGBoost** (`xgboost_service.py`) — supervised classifier, AUROC ~0.80, trained on CERT v4.2 labeled data → Signal A (tabular)
2. **LSTM Autoencoder** (`lstm_service.py`) — 10-day window temporal anomaly, AUROC 0.6293 → Signal A (temporal, when 10-day history exists)
3. Signal A fused: `A = 0.9 × LSTM + 0.1 × XGB`
4. **Isolation Forest** (`isolation_forest_service.py`) — unsupervised baseline, AUROC 0.6065 (supplemental)
5. **Baseline deviation** (`baseline_service.py`) — 14-day rolling mean/std → Signal B
6. **Context indicators** → Signal C
7. **Asset tier** (`AssetRegistry`) → Signal D
8. **Risk Engine** (`risk_engine.py`): `R = 0.40A + 0.35B + 0.15C + 0.10D` → sigmoid → band (LOW/MEDIUM/HIGH/CRITICAL)
9. **SHAP** (`shap_explainer.py`) — TreeExplainer (IF/XGB) + GradientExplainer (LSTM) → `EventExplanation`
10. **MITRE ATT&CK** (`mitre_mapper.py`) — maps 13 CERT features to Enterprise TTPs
11. **AlertDispatcher** — email (SMTP) + Slack webhook + dashboard for HIGH/CRITICAL
12. **IncidentService** — auto-creates case on CRITICAL
13. **AuditLog** — immutable record of all pipeline actions

### 13 CERT Features

`login_count`, `after_hours_logins`, `logoff_count`, `file_ops_count`, `exe_file_count`, `http_count`, `unique_urls`, `device_events`, `emails_sent`, `emails_after_hours`, `avg_attachments`, `session_ratio`, `after_hrs_ratio`

### Database (PostgreSQL + TimescaleDB)

Migrations in `alembic/versions/` (001–015). Key models in `app/models/`:

- `User` + `Department` — roles: employee, analyst, manager, team_lead, hod, admin
- `NormalizedEvent` — unified security event (JSONB detail)
- `UserBaseline` — 14-day rolling mean/std per metric (JSONB)
- `AnomalyScore` — IF score + LSTM score + fused Signal A
- `RiskScore` — 4-signal composite risk + band
- `Alert` + `AlertChannelLog` — multi-channel dispatch
- `IncidentCase` — SOC workflow (MITRE TTP IDs in PostgreSQL ARRAY)
- `AuditLog` — immutable
- `AssetRegistry` — Crown Jewel tiers (TIER1–4)
- `StorageBackupEntry` + `RecoveryRequest` — M9 vault
- `ConnectorConfig` — third-party credentials

### Workers

- `app/workers/log_consumer.py` — bti_worker entry; consumes RabbitMQ "raw_events"
- `app/workers/pipeline_worker.py` — full ML pipeline (steps 1–13 above)
- `app/workers/alert_escalation_worker.py` — bti_scheduler entry; APScheduler SLA jobs

## Frontend (`frontend/`)

- **Stack**: React 19, Vite 8, Tailwind CSS 3, React Router 7, Axios, Recharts
- **Entry**: `src/main.jsx` → `src/App.jsx` (role-gated routes)
- **API client**: `src/api/client.js` — Axios + JWT Bearer interceptor

### Pages

`Dashboard`, `Alerts`, `Incidents`, `IncidentDetail`, `UserProfile`, `Heatmap`, `Assets`, `Audit`, `Storage`, `Hunt`, `Connectors`, `Settings`, `Login`, `UserManagement`

### Role Hierarchy

| Role | Access |
|------|--------|
| `employee` | Storage vault only |
| `analyst` | Dashboard, Alerts, Incidents, Users, Hunt, Storage |
| `team_lead` | + Heatmap |
| `manager` | + Assets, Connectors, Audit |
| `hod` | + Settings |
| `admin` | Full (including UserManagement) |

## Electron Agent (`electron-agent/`)

- **Stack**: Electron 28, chokidar (file watch), axios, sql.js, form-data
- **Entry**: `main.js`
- Monitors Windows endpoints silently after user consent
- Collects 13 CERT features via PowerShell queries against Windows Event Logs
- Watches Downloads/Desktop/Documents via chokidar
- Polls Win32_LogicalDisk every 3s for USB events
- Spawns Python subprocess for Gmail polling every 5 min
- Sends hourly heartbeat to `/api/v1/ingestion/events`

## ML Training (`ml/`)

- `ml/notebooks/train_isolation_forest.py` — trains IF on CERT r4.2
- `ml/notebooks/train_lstm.py` — trains LSTM Autoencoder
- `ml/notebooks/kaggle_xgboost_training.py` — trains XGBoost
- Training data: `data/cert_dataset/` — 5 CSVs (logon, file, http, device, email) from CERT v4.2

## Utility Scripts (`backend/scripts/`)

| Script | Purpose |
|--------|---------|
| `seed_demo_users.py` | Create demo SOC accounts |
| `seed_historical_data.py` | Populate DB with historical data |
| `simulate_user_threat.py` | Simulate insider threat for demos |
| `realtime_cert_collector.py` | Collect from CERT dataset in real time |
| `live_windows_shipper.py` | Ship live Windows events to backend |
| `gmail_poller.py` / `gdrive_poller.py` | SaaS event pollers |
| `enable_windows_audit.ps1` | Enable Windows Security Auditing |
| `vpn_connect.ps1` / `vpn_disconnect.ps1` / `vpn_monitor.ps1` | VPN lifecycle |
| `add_display_score_column.py` / `add_missing_columns.py` | DB migration helpers |
| `clear_minio.py` | Clear MinIO storage |

## Development Workflow

### Starting the Platform

```bash
docker compose up -d
```

### Updating Backend Code on Windows

Volume mount does NOT auto-reload on Windows. Always use:

```bash
docker cp backend/. bti_backend:/app/
docker restart bti_backend

# For worker:
docker cp backend/. bti_worker:/app/
docker restart bti_worker
```

### Running DB Migrations

```bash
docker exec bti_backend alembic upgrade head
```

### Seeding Demo Data

```bash
docker exec bti_backend python scripts/seed_demo_users.py
docker exec bti_backend python scripts/seed_historical_data.py
```

### Frontend Dev Server

```bash
cd frontend && npm run dev   # http://localhost:5173
```

### Running Tests

```bash
docker exec bti_backend pytest
```

## Key Ports at a Glance

| Service | Port |
|---------|------|
| Frontend | 5173 |
| Backend API | 8000 |
| PostgreSQL | 5433 |
| RabbitMQ AMQP | 5672 |
| RabbitMQ UI | 15672 |
| Redis | 6379 |
| MinIO API | 9000 |
| MinIO Console | 9001 |
| pgAdmin | 5050 |
