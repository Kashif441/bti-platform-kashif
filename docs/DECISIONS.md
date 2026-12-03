# BTI Platform - Decisions Log

This file records all significant architectural, technical, and design decisions.
Every entry requires owner approval before being added.

**Status values:** Approved | Rejected | Pending

---

## Approved Decisions

### D1 - ML Model Selection: XGBoost + LSTM Autoencoder + Isolation Forest
- **Status:** Approved
- **Date:** Pre-sprint (established before Nov 2026)
- **Decision:** Use three ML models: XGBoost (supervised tabular), LSTM Autoencoder (temporal), Isolation Forest (unsupervised)
- **Rationale:** Provides supervised, temporal, and unsupervised coverage. Each model addresses a different threat pattern. Trained on CERT v4.2 which has labeled insider threat data for supervised training.
- **Signal fusion:** `A = 0.9 × LSTM + 0.1 × XGB` (LSTM weighted higher for temporal patterns)
- **Risk formula:** `R = 0.40A + 0.35B + 0.15C + 0.10D`
- **Impact:** Core of M3 and M4 - cannot be changed without full ML retraining and pipeline rework
- **Reversal cost:** High - requires new training pipeline, new artifacts, schema changes
- **Do not change without:** Supervisor approval, full team agreement, and re-training

---

### D2 - Self-Hosted Infrastructure via Docker Compose
- **Status:** Approved
- **Date:** Pre-sprint
- **Decision:** All infrastructure (PostgreSQL, Redis, RabbitMQ, MinIO) runs in Docker Compose - no cloud provider dependencies
- **Rationale:** SME target market needs an affordable, self-hosted solution with no recurring cloud costs. Aligns with the FYP scope.
- **Impact:** All development and deployment uses `docker compose up -d`
- **Reversal cost:** High - would require cloud migration

---

### D3 - PostgreSQL + TimescaleDB for Time-Series Behavioral Data
- **Status:** Approved
- **Date:** Pre-sprint
- **Decision:** Use TimescaleDB extension on PostgreSQL 15 for behavioral telemetry time-series data
- **Rationale:** Avoids a separate time-series database (like InfluxDB) while enabling efficient temporal queries on `NormalizedEvent`. Keeps the infrastructure stack smaller.
- **Reversal cost:** Medium - TimescaleDB-specific queries would need rewriting

---

### D4 - React 19 + Vite 8 Frontend Stack
- **Status:** Approved
- **Date:** Pre-sprint
- **Decision:** React 19 with Vite build tool, Tailwind CSS 3, React Router 7, Recharts
- **Rationale:** Modern stack, fast build times, component-based architecture suits role-gated multi-page application
- **Reversal cost:** High - full frontend rewrite

---

### D5 - CERT Insider Threat Dataset v4.2 for ML Training
- **Status:** Approved
- **Date:** Pre-sprint
- **Decision:** Train all ML models on CERT r4.2 dataset (5 CSVs: logon, file, http, device, email)
- **Rationale:** Industry-standard academic benchmark for insider threat research. Required for academic credibility and reproducibility.
- **Impact:** 13 specific CERT features are fixed. Changing features requires full re-training of all models.
- **Reversal cost:** High - requires new dataset, new training, new artifact files

---

### D6 - Asynchronous ML Pipeline via RabbitMQ
- **Status:** Approved
- **Date:** Pre-sprint
- **Decision:** FastAPI ingestion endpoint immediately publishes events to RabbitMQ; ML pipeline runs in separate `bti_worker` container
- **Rationale:** Prevents the HTTP layer from blocking on ML inference (which can take >1s). Allows the endpoint to return 202 Accepted immediately.
- **Impact:** All ML processing is decoupled from the API - results appear in DB asynchronously
- **Reversal cost:** Medium - could inline pipeline but would hurt API latency

---

### D7 - Complete Documentation System Created
- **Status:** Approved
- **Date:** 2026-11-16
- **Decision:** Create 8 documentation files: CLAUDE.md (updated), MEMORY.md, docs/ARCHITECTURE.md, docs/API_DOCUMENTATION.md, docs/DEVELOPMENT_STATUS.md, docs/KNOWN_ISSUES.md, docs/DECISIONS.md, docs/PROJECT_LOG.md
- **Rationale:** Establish permanent project memory, governance rules, and FYP protection across Claude Code sessions
- **Approved by:** Abdul Moueed

---

## Pending Decisions

*(None currently)*

---

## Rejected Decisions

*(None recorded yet)*

---

## Decision Template

```markdown
### D[n] - [Short title]
- **Status:** Approved | Rejected | Pending
- **Date:** YYYY-MM-DD
- **Proposed by:** [Name]
- **Decision:** [What was decided]
- **Rationale:** [Why this was chosen]
- **Alternatives considered:** [What else was considered and why rejected]
- **Impact:** [Which modules/files are affected]
- **Reversal cost:** Low | Medium | High
- **Approved by:** [Name]
```

---

*Last updated: 2026-11-16 | Approved by: Abdul Moueed*
