# BTI Platform - System Architecture (Overview)

This is the top-level architecture summary. For the fully detailed container diagram,
database schema table, ML signal formulas, authentication flow, frontend route table,
and Electron agent internals, see `docs/ARCHITECTURE.md` (the canonical deep reference).
This document gives the big picture and points into the other `03_System_Design/` files
for depth on each subsystem.

---

## 1. Actors

| Actor | Description |
|-------|-------------|
| Employee | End user whose endpoint runs the Electron Agent; limited to Storage/Agent/Scans in the UI |
| Analyst | SOC analyst - Dashboard, Alerts, Incidents, Hunt, Users, Storage |
| Team Lead | Analyst scope + Heatmap |
| Manager | Team Lead scope + Assets, Connectors, Audit, Reports |
| IT Head (formerly `hod`) | Manager scope + Settings, user approval/suspension/reactivation workflows |
| Admin | Full platform access including User Management |
| Electron Agent (system actor) | Runs on Windows endpoints, sends hourly telemetry + file/USB events |
| Third-party connectors (system actors) | Slack, Jira, Google Drive, VPN, Gmail, GitLab feed events in |

---

## 2. Major Subsystems

```
┌─────────────────────┐
│ Electron Agent       │  Windows endpoint - behavioral telemetry + file/USB monitoring
└──────────┬───────────┘
           │ HMAC-token-authenticated HTTPS
           ▼
┌─────────────────────┐
│ FastAPI Backend      │  REST API, auth, ingestion, transactional outbox
│ (bti_backend :8000)  │
└──────────┬───────────┘
           │ publish
           ▼
┌─────────────────────┐
│ RabbitMQ             │  "raw_events" queue - decouples HTTP from ML inference
│ (bti_rabbitmq)        │
└──────────┬───────────┘
           │ consume
           ▼
┌─────────────────────┐
│ Pipeline Worker       │  ML inference → risk fusion → explainability → alerting → audit
│ (bti_worker)          │
└──────────┬───────────┘
           │
           ▼
┌─────────────────────┐      ┌─────────────────┐      ┌───────────────┐
│ PostgreSQL 15 +       │◄───►│ Redis            │      │ MinIO          │
│ TimescaleDB           │     │ (sessions, TOTP  │      │ (file evidence │
│ (bti_postgres :5433)  │     │  vault sessions) │      │  vault, M9)    │
└──────────┬───────────┘      └─────────────────┘      └───────────────┘
           │
           ▼
┌─────────────────────┐
│ APScheduler           │  Nightly baseline recompute, 60s SLA escalation,
│ (bti_scheduler)       │  heartbeat monitor, auto-suspension, outbox retry
└──────────┬───────────┘
           │
           ▼
┌─────────────────────┐
│ React Frontend        │  Role-gated SPA, JWT bearer auth, Axios client
│ (:5173 dev / :3000    │
│  nginx in Docker)     │
└─────────────────────┘
```

---

## 3. Design Principles

- **Asynchronous by default.** The HTTP ingestion path never blocks on ML inference; events
  are queued via RabbitMQ and processed by a separate worker container.
- **Defense in depth on roles.** Role checks are enforced server-side with `require_roles()`
  decorators on every endpoint; frontend route guards are convenience only, not the security
  boundary (see `docs/09_User_Documentation/` demo notes and `DEMO_GUIDE.md` Step 10).
- **Self-hosted, no cloud dependency.** All infrastructure runs via `docker-compose.yml` -
  Postgres, RabbitMQ, Redis, MinIO - to fit the SME deployment target (Decision D2 in
  `docs/DECISIONS.md`).
- **Explainability is first-class.** Every risk score that triggers an alert/incident carries
  a SHAP explanation and a MITRE ATT&CK technique mapping, not just a number.
- **Immutable audit trail.** The audit log is insert-only; no code path updates or deletes an
  audit row.

---

## 4. Where to Go Next

| Document | Covers |
|----------|--------|
| `HIGH_LEVEL_DESIGN.md` | Subsystem responsibilities and the full event lifecycle, including all scheduler jobs |
| `LOW_LEVEL_DESIGN.md` | Exact signal-fusion math, risk calibration, and agent token HMAC validation |
| `COMPONENT_DESIGN.md` | Backend services, frontend component structure, Electron agent modules |
| `DATABASE_DESIGN.md` | Table groupings by domain and key relationships |
| `ERD.md` | Entity-relationship diagram (Mermaid) |
| `UI_UX_DESIGN.md` | Page inventory, role gating, and UX design intent |
| `../ARCHITECTURE.md` | Canonical deep reference: container list, full DB schema table, migration history, auth flow, frontend route table, Electron agent architecture |

---

*Last updated: 2026-12-03*
