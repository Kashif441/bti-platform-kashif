# BTI Platform - Project Structure

A walkthrough of the `bti-platform/` repository layout, based on the directories actually
present in the codebase. For the system architecture these folders implement, see
`docs/ARCHITECTURE.md`. For the module-by-module implementation status, see
`docs/DEVELOPMENT_STATUS.md`.

---

## 1. Top level

```
bti-platform/
├── backend/            FastAPI application, ML services, Alembic migrations, tests
├── frontend/           React 19 + Vite SPA (role-gated dashboard)
├── electron-agent/     Windows endpoint agent (Electron 28 main process)
├── data/               CERT dataset and the synthetic asset simulator
├── ml/                 Model training notebooks and evaluation artifacts
├── docs/               Project documentation (this tree)
├── docker-compose.yml  Defines all 8 services (postgres, rabbitmq, redis, minio,
│                       pgadmin, backend, worker, scheduler) plus frontend
├── CLAUDE.md           Permanent project memory, governance rules, architecture reference
├── MEMORY.md           Documentation index
├── SETUP.md            Developer setup guide
├── DEMO_GUIDE.md        FYP demonstration script
└── CHANGELOG.md         Security-improvements changelog
```

---

## 2. `backend/app/`

```
backend/app/
├── main.py                       FastAPI app factory; loads all ML models at startup
├── api/v1/
│   ├── router.py                 Registers every endpoint module under /api/v1
│   └── endpoints/                One file per resource/module
│       ├── auth.py                Login, TOTP, invite/approval, security questions
│       ├── ingestion.py           M1 - receives Electron agent events
│       ├── baseline.py            M2 - 14-day rolling behavioral baseline
│       ├── anomaly.py             M3 - ML anomaly scores (XGBoost/LSTM/IF)
│       ├── risk.py                M4 - composite risk scores
│       ├── explain.py             M5 - SHAP explanations
│       ├── hunt.py                M5.1 - NLP threat hunting
│       ├── alerts.py              M6 - alert dispatch and acknowledgement
│       ├── audit.py               M7 - immutable audit trail
│       ├── heatmap.py             M8 - department risk heatmap
│       ├── storage.py             M9 - MinIO file evidence vault
│       ├── incidents.py           SOC incident case management
│       ├── assets.py               Crown Jewel asset registry
│       ├── users.py                User management, invite/approval workflow
│       ├── usb.py                  USB activity events
│       ├── connector_config.py     Third-party connector configuration
│       ├── connectors/             Per-integration connector implementations
│       ├── reports.py              PDF/CSV report generation
│       ├── retrain.py              Model retraining trigger
│       └── agent.py                Electron agent management/provisioning
├── core/
│   ├── config.py                  Pydantic Settings - all environment variables
│   ├── security.py                JWT issuance/verification, password hashing
│   ├── database.py                SQLAlchemy session management
│   └── rabbitmq.py                RabbitMQ connection handling
├── services/                      Business logic, one concern per file
│   ├── pipeline_worker.py          Full ML pipeline orchestration (consumed by bti_worker)
│   ├── risk_engine.py              4-signal risk fusion
│   ├── xgboost_service.py          XGBoost inference
│   ├── lstm_service.py             LSTM Autoencoder inference
│   ├── isolation_forest_service.py Isolation Forest inference
│   ├── shap_explainer.py           SHAP explanation generation
│   ├── baseline_service.py         14-day rolling baseline computation
│   ├── totp_service.py             TOTP/MFA helpers
│   ├── retrain_service.py          Model retraining
│   ├── email_service.py            Centralized SMTP sender
│   ├── heartbeat_monitor.py        Agent heartbeat monitoring, force-logout
│   └── auto_suspension_worker.py   Auto-suspension on sustained CRITICAL risk
├── models/                         SQLAlchemy ORM models, one file per entity (18 files)
├── ml_artifacts/                   Trained model files (xgb/lstm/isolation-forest + scalers)
├── alembic/versions/                Database migrations, sequentially numbered
└── tests/                          pytest test files, one per feature/scenario (17+ files)
```

---

## 3. `frontend/src/`

```
frontend/src/
├── App.jsx                 Root router; declares each route's minimum required role
├── api/
│   └── client.js           Single Axios instance; JWT Bearer interceptor, 401 → /login
├── pages/                  One component per route (20+ pages)
│   ├── Landing.jsx, Login.jsx, SetPassword.jsx, SetSecurityQuestions.jsx,
│   │   TotpSetup.jsx, SecurityChallenge.jsx, ResetTotp.jsx    Public / onboarding flows
│   ├── Dashboard.jsx                                         Risk scores, anomaly charts
│   ├── Alerts.jsx, Incidents.jsx, IncidentDetail.jsx          SOC workflows
│   ├── Hunt.jsx                                               NLP threat hunting
│   ├── Storage.jsx, FileScanHistory.jsx                       Evidence vault (M9)
│   ├── Heatmap.jsx                                             Department risk heatmap (M8)
│   ├── Assets.jsx, Connectors.jsx, Audit.jsx                   Management views
│   ├── Settings.jsx, UserProfile.jsx, Reports.jsx, AgentDownload.jsx
│   └── manage/UserManagement.jsx                               Admin user CRUD
└── components/             Shared UI components, including SHAPChart.jsx / SHAPWaterfallChart.jsx
```

---

## 4. `electron-agent/`

```
electron-agent/
├── main.js                  Electron main process entry point, system tray
├── preload.js                Renderer preload script
├── consent.html               User consent screen
├── watcher.js                  Filesystem monitoring (Downloads/Desktop/Documents)
├── usb-monitor.js               USB device event polling
├── browser-history.js           Browser history collection
├── vpn-monitor.js / vpn-extension-scanner.js   VPN activity monitoring
├── feature-collector.js         Assembles the 13 CERT features from raw signals
├── file-scanner.js               File content/extension risk scanning
├── scan-queue.js                 Persistent retry queue (survives process restarts)
├── uploader.js                   HTTP upload to backend ingestion endpoint
├── auth-headers.js               Agent token header construction
├── agent-config.json             Per-install agent configuration (token, server URL)
├── companion-extension/          Browser companion extension
├── native-host/                  Native messaging host for the companion extension
└── tests/                        Scenario-named Node test scripts (no framework harness)
```

---

## 5. `data/` and `ml/`

```
data/
├── cert_dataset/                 CERT Insider Threat Dataset (r4.2 / r6.2) source files
└── synthetic_asset_simulator.py  Generates synthetic asset/event data for demos and tests

ml/
├── notebooks/                    Model training notebooks (XGBoost, LSTM Autoencoder, EDA)
└── evaluation/                   Saved evaluation outputs referenced by docs/MODEL_EVALUATION.md
```

---

## 6. `docs/`

The existing flat documentation set (`ARCHITECTURE.md`, `API_DOCUMENTATION.md`,
`DEVELOPMENT_STATUS.md`, `KNOWN_ISSUES.md`, `DECISIONS.md`, `PROJECT_LOG.md`,
`MODEL_EVALUATION.md`, `SECRET_MANAGEMENT.md`, `module-implementation-comparison.md`,
`BTI_API_Collection.postman.json`) remains at the top of `docs/` as the primary
engineering-governance record described in `CLAUDE.md`. The numbered subfolders
(`01_Project_Overview/` through `10_Project_Management/`) hold the broader FYP
documentation set and cross-reference the files above rather than duplicating them.

*Last updated: 2026-12-03*
