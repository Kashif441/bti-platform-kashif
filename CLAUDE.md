# BTI Platform - CLAUDE.md
# Permanent Project Memory, Architecture Reference & Governance Rules

> **MANDATORY SESSION START:**
> Read this entire file before doing anything else.
> Check git status. Review Section 7 (Known Issues) and Section 8 (Development Status).
> NOTHING changes without explicit owner approval.

---

## 0. Mandatory Development Workflow

**Every request follows this exact workflow. No exceptions.**

| Step | Action | Rule |
|------|--------|------|
| 1 | **Understand** | Read the request. Inspect relevant files read-only. |
| 2 | **Investigate** | Identify affected files, dependencies, risks to other modules. |
| 3 | **Explain** | Tell owner: what needs to change, which files, what could break. |
| 4 | **Ask Permission** | Present exact plan. WAIT for explicit approval. Do not start. |
| 5 | **Implement** | After approval only. Implement EXACTLY what was authorized. No extras. |
| 6 | **Verify** | Run safe, non-destructive tests. Confirm nothing broke. |
| 7 | **Report** | Explain what changed, files affected, test results, what remains. Ask before updating docs. |

**Analysis permission ≠ implementation permission.**
**Approval of one change ≠ approval of related changes.**
**When in doubt: STOP, EXPLAIN, ASK.**

---

## 1. FYP Protection Rules (Non-Negotiable)

This is an academic Final Year Project. These rules apply in every session:

- Never remove, replace, or disable existing working functionality.
- Never change the ML model selection (XGBoost, LSTM, Isolation Forest) without approval.
- Never redesign the architecture independently.
- Never introduce paid or license-restricted dependencies.
- Never modify a teammate's modules without owner approval and coordination.
- Never overwrite or discard existing Git changes.
- Never perform destructive Git operations (force push, reset --hard, branch -D) without explicit instruction.
- Never expose credentials, tokens, or private configuration values in any file.
- Never mark a feature as complete unless it has been implemented and verified.
- Respect the approved project scope. Do not add features outside it.

---

## 2. Project Identity

| Field | Value |
|-------|-------|
| **Project Name** | BTI Platform - Behavioral Threat Intelligence |
| **Type** | Final Year Project (FYP) - Academic |
| **Purpose** | SME-focused insider threat detection and response platform |
| **Repository** | https://github.com/abdul15x/bti-platform |
| **Main Branch** | `main` |
| **Active Branch** | `feature/moueed-m3-m4-m5` |
| **Last Audit** | 2026-11-16 |

---

## 3. Team Structure

| Member | Branch | Modules |
|--------|--------|---------|
| Abdul Moueed (owner) | `feature/moueed-m3-m4-m5` | M3 Anomaly, M4 Risk Engine, M5 SHAP Explain, M5.1 NLP Hunt |
| Kashif | `feature/kashif-auth-m1-m2` | M1 Ingestion, M2 Baseline, Authentication |
| Hamza | `feature/hamza-m6-m7-m9` | M6 Alerts, M7 Audit, M9 Storage |

**Rule:** Cross-module changes require owner approval and teammate coordination.

---

## 4. Technology Stack

### Backend
| Component | Technology | Version |
|-----------|-----------|---------|
| Framework | FastAPI + Uvicorn | 0.141 |
| Language | Python | 3.11 |
| ORM | SQLAlchemy | - |
| Migrations | Alembic | 001–020 (verified) |
| Task Queue | RabbitMQ | 3 |
| Cache | Redis | 7 |
| File Storage | MinIO | - |
| Scheduler | APScheduler | - |

### Frontend
| Component | Technology | Version |
|-----------|-----------|---------|
| Framework | React | 19 |
| Build Tool | Vite | 8 |
| Styling | Tailwind CSS | 3 |
| Routing | React Router | 7 |
| HTTP Client | Axios | - |
| Charts | Recharts | - |

### Database
| Component | Technology |
|-----------|-----------|
| Primary DB | PostgreSQL 15 + TimescaleDB |

### Infrastructure
| Container | Image | Port |
|-----------|-------|------|
| `bti_postgres` | postgres:15 + TimescaleDB | 5433 |
| `bti_rabbitmq` | rabbitmq:3-management | 5672 / 15672 |
| `bti_redis` | redis:7 | 6379 |
| `bti_pgadmin` | pgadmin4 | 5050 |
| `bti_minio` | minio/minio | 9000 / 9001 |
| `bti_backend` | ./backend | 8000 |
| `bti_worker` | ./backend | - |
| `bti_scheduler` | ./backend | - |

---

## 5. Architecture

```
Electron Agent (Windows endpoint)
  └── POST /api/v1/ingestion/events (hourly, 13 CERT features)

FastAPI Backend (port 8000)
  └── publishes to RabbitMQ "raw_events" queue

RabbitMQ Worker (bti_worker)
  └── pipeline_worker.py: XGB → LSTM → Fuse → Baseline → Risk → SHAP → Alert → Audit

APScheduler (bti_scheduler)
  ├── Nightly 00:00 UTC: recompute all user baselines
  └── Every 60s: SLA escalation (auto-suspend CRITICAL after 30 min unacked)

PostgreSQL 15 + TimescaleDB  ←→  Redis (session cache)  ←→  MinIO (file vault)

React Frontend (port 5173) - role-based SPA
```

See `docs/ARCHITECTURE.md` for detailed diagrams and flow documentation.

---

## 6. Key Files Reference

```
bti-platform/
├── backend/app/
│   ├── main.py                         # FastAPI app factory, ML model init at startup
│   ├── api/v1/router.py                # Route registration under /api/v1
│   ├── core/config.py                  # Pydantic Settings (env vars)
│   ├── core/security.py                # JWT + password hashing
│   ├── core/database.py                # DB session management
│   ├── core/rabbitmq.py                # RabbitMQ connection
│   ├── services/pipeline_worker.py     # Full ML pipeline (13 steps)
│   ├── services/risk_engine.py         # 4-signal risk fusion
│   ├── services/xgboost_service.py     # XGBoost inference
│   ├── services/lstm_service.py        # LSTM Autoencoder inference
│   ├── services/isolation_forest_service.py
│   ├── services/shap_explainer.py      # SHAP explanations
│   ├── services/baseline_service.py    # 14-day rolling baseline
│   ├── services/totp_service.py        # MFA/TOTP (verified exists)
│   ├── services/retrain_service.py     # Model retraining (verified exists)
│   ├── ml_artifacts/                   # Trained model files (all 7 verified present)
│   │   ├── xgb_model.pkl / xgb_scaler.pkl
│   │   ├── lstm_model.keras / lstm_scaler.pkl / lstm_threshold.json
│   │   ├── isolation_forest_retrained.pkl / if_scaler_retrained.pkl
│   │   └── feature_columns.json
│   ├── models/                         # SQLAlchemy models (18 files)
│   ├── alembic/versions/               # DB migrations (001–020)
│   └── tests/                          # 17+ test files (content verification needed)
├── frontend/src/
│   ├── App.jsx                         # Root router + role-gated routes
│   ├── api/client.js                   # Axios + JWT Bearer interceptor
│   └── pages/                          # 20+ page components
├── docs/
│   ├── BTI_API_Collection.postman.json
│   ├── module-implementation-comparison.md
│   ├── ARCHITECTURE.md
│   ├── API_DOCUMENTATION.md
│   ├── DEVELOPMENT_STATUS.md
│   ├── KNOWN_ISSUES.md
│   ├── DECISIONS.md
│   └── PROJECT_LOG.md
├── docker-compose.yml
├── .env.example
├── CLAUDE.md                           # This file
└── MEMORY.md                           # Documentation index
```

---

## 7. Known Issues & Bugs (Verified - 2026-11-16)

| # | Severity | File | Issue |
|---|----------|------|-------|
| B1 | **Critical** | `app/api/v1/endpoints/incidents.py:443` | `_synthetic_fallback` bad import - crashes PDF export with `ImportError` |
| B2 | **Critical** | `app/main.py` | CORS `allow_origins=["*"]` + `allow_credentials=True` simultaneously - violates browser spec |
| B3 | **Critical** | `app/core/config.py:25` | `JWT_SECRET_KEY = "changeme"` insecure default - must be overridden in every environment |
| B4 | **High** | `app/api/v1/endpoints/storage.py` | `localhost:9000` hardcoded for MinIO presigned URLs - broken outside local dev |
| B5 | **High** | `app/api/v1/endpoints/risk.py:199` | `is_synthetic: True` fake data returned silently to analyst UI |
| B6 | **High** | `backend/tests/` | 17+ test files exist - content not yet fully verified |

See `docs/KNOWN_ISSUES.md` for full details, impact, and recommended fixes.

---

## 8. Development Status Summary

| Module | Status | Owner |
|--------|--------|-------|
| M1 - Ingestion | Complete | Kashif |
| M2 - Baseline | Complete | Kashif |
| M3 - Anomaly Detection | Complete | Moueed |
| M4 - Risk Engine | Complete (synthetic fallback bug B5) | Moueed |
| M5 - SHAP Explanations | Complete | Moueed |
| M5.1 - NLP Threat Hunt | Complete | Moueed |
| M6 - Alert Dispatch | Complete | Hamza |
| M7 - Audit Trail | Complete | Hamza |
| M8 - Heatmap | Complete | - |
| M9 - File Evidence Vault | Complete (presigned URL bug B4) | Hamza |
| Auth + TOTP/MFA | Complete | Kashif |
| Retrain Feature | Exists - depth unverified | - |
| PDF Export | Broken (B1) | - |
| Test Suite | 17+ files - content unverified | - |

See `docs/DEVELOPMENT_STATUS.md` for full per-feature breakdown.

---

## 9. API Endpoints

| Prefix | Purpose | Endpoint File |
|--------|---------|--------------|
| `/auth` | JWT auth + TOTP/MFA | `auth.py` |
| `/ingestion` | M1 - receive endpoint events | `ingestion.py` |
| `/assets` | Crown Jewel asset registry | `assets.py` |
| `/baseline` | M2 - behavioral baseline | `baseline.py` |
| `/anomaly` | M3 - ML anomaly scores | `anomaly.py` |
| `/risk` | M4 - composite risk scores | `risk.py` |
| `/explain` | M5 - SHAP explanations | `explain.py` |
| `/hunt` | M5.1 - NLP threat hunting | `hunt.py` |
| `/incidents` | SOC incident case management | `incidents.py` |
| `/alerts` | M6 - alert dispatch and ack | `alerts.py` |
| `/audit` | M7 - immutable audit trail | `audit.py` |
| `/heatmap` | M8 - department risk heatmap | `heatmap.py` |
| `/storage` | M9 - MinIO file evidence vault | `storage.py` |
| `/users` | User management | `users.py` |
| `/usb` | USB activity events | `usb.py` |
| `/connectors` | Third-party integrations | `connector_config.py` |
| `/reports` | Reports generation | `reports.py` (verified exists) |
| `/retrain` | Model retraining | `retrain.py` (verified exists) |
| `/agent` | Electron agent management | `agent.py` (verified exists) |

---

## 10. ML Pipeline

Three models run in sequence per ingested event:

1. **XGBoost** (`xgboost_service.py`) - Supervised, AUROC ~0.80, tabular features
2. **LSTM Autoencoder** (`lstm_service.py`) - Temporal anomaly, AUROC 0.6293, 10-day window
3. **Signal A fusion**: `A = 0.9 × LSTM + 0.1 × XGB`
4. **Isolation Forest** (`isolation_forest_service.py`) - Unsupervised, AUROC 0.6065
5. **Baseline deviation** - 14-day rolling mean/std → Signal B
6. **Context indicators** → Signal C
7. **Asset tier** (Crown Jewel registry) → Signal D
8. **Risk Engine**: `R = 0.40A + 0.35B + 0.15C + 0.10D` → sigmoid → band
9. **SHAP** - TreeExplainer + GradientExplainer
10. **MITRE ATT&CK mapper** - 13 CERT features → Enterprise TTPs
11. **AlertDispatcher** - SMTP + Slack + dashboard
12. **IncidentService** - auto-creates case on CRITICAL
13. **AuditLog** - immutable pipeline record

**All 7 ML artifact files are present and verified** in `backend/app/ml_artifacts/`.

### 13 CERT Features
`login_count`, `after_hours_logins`, `logoff_count`, `file_ops_count`, `exe_file_count`,
`http_count`, `unique_urls`, `device_events`, `emails_sent`, `emails_after_hours`,
`avg_attachments`, `session_ratio`, `after_hrs_ratio`

---

## 11. Authentication & Authorization

- **Method**: JWT Bearer tokens
- **MFA**: TOTP (verified: `totp_service.py`, `TotpSetup.jsx`, `SecurityChallenge.jsx`, `ResetTotp.jsx`)
- **Secret**: `JWT_SECRET_KEY` env var - NEVER use the "changeme" default (see Bug B3)

| Role | Access |
|------|--------|
| `employee` | Storage vault only |
| `analyst` | Dashboard, Alerts, Incidents, Users, Hunt, Storage |
| `team_lead` | + Heatmap |
| `manager` | + Assets, Connectors, Audit |
| `hod` | + Settings |
| `admin` | Full access including UserManagement |

---

## 12. Environment Variables (Names Only - Never Store Values Here)

```
DATABASE_URL           REDIS_URL              RABBITMQ_URL
JWT_SECRET_KEY         JWT_ALGORITHM          ACCESS_TOKEN_EXPIRE_MINUTES
MINIO_ENDPOINT         MINIO_ACCESS_KEY       MINIO_SECRET_KEY
MINIO_BUCKET           SMTP_HOST              SMTP_PORT
SMTP_USER              SMTP_PASSWORD          SLACK_WEBHOOK_URL
CORS_ORIGINS           TOTP_ISSUER
```

See `.env.example` for the full list. Never store actual values in any documentation file.

---

## 13. Development Commands

```bash
# Start all containers
docker compose up -d

# Update backend code (Windows - volume mount does NOT auto-reload)
docker cp backend/. bti_backend:/app/
docker restart bti_backend
docker cp backend/. bti_worker:/app/
docker restart bti_worker

# Run DB migrations
docker exec bti_backend alembic upgrade head

# Seed demo data
docker exec bti_backend python scripts/seed_demo_users.py
docker exec bti_backend python scripts/seed_historical_data.py

# Frontend dev server → http://localhost:5173
cd frontend && npm run dev

# Run tests
docker exec bti_backend pytest
```

### Key Ports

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

---

## 14. Session Start Checklist

Before doing anything in a new session:

- [ ] Read this entire file
- [ ] `git status` and `git log --oneline -5` (read-only)
- [ ] Check current branch (should be `feature/moueed-m3-m4-m5` for Moueed's work)
- [ ] Review Section 7 (Known Issues) for open bugs
- [ ] Review Section 8 (Development Status) for current progress
- [ ] Check `docs/DEVELOPMENT_STATUS.md` for detailed per-module status
- [ ] Do NOT repeat already-completed work without verification
- [ ] Do NOT assume a previous session's implementation succeeded

---

## 15. Decisions Log

See `docs/DECISIONS.md` for all approved and rejected architectural decisions.

---

## 16. Pending Approvals

*(None currently - to be updated when changes are proposed)*

---

## 17. Important Inconsistencies Found (2026-11-16)

Discovered by comparing the original CLAUDE.md against the actual codebase:

| Field | Original Said | Actual Codebase Has |
|-------|--------------|-------------------|
| Migrations | 001–015 | 001–020 |
| Frontend pages | 14 pages | 20+ pages |
| TOTP/MFA | Not mentioned | Fully implemented |
| Retrain feature | Not mentioned | Endpoint + service exist |
| Reports feature | Not mentioned | Endpoint + page exist |
| Test files | "Run pytest" | 17+ test files (content unverified) |

---

*Last updated: 2026-11-16 | Reason: Initial governance setup | Approved by: Abdul Moueed*
