# BTI Platform - Database Design

Narrative companion to the full schema table in `../ARCHITECTURE.md` §3. This document
groups tables by domain and explains the key relationships between them. For a visual
entity-relationship diagram, see `ERD.md`.

**Engine:** PostgreSQL 15 with the TimescaleDB extension (Decision D3, `docs/DECISIONS.md`),
chosen to support efficient time-series queries on behavioral event data without
introducing a separate time-series database.

**Migration history:** Alembic versions `001`–`020` were verified present as of the
2026-11-16 audit, but `SETUP.md` (a later source) references migrations through at
least `028`, including migration `024` (agent token HMAC hashing). The exact current
head should be re-verified against `backend/alembic/versions/` rather than assumed from
either snapshot.

---

## 1. Identity & Access

| Table | Purpose |
|-------|---------|
| `users` | Core identity: email, role, department, hashed password, account lifecycle fields (`account_status`, invite/approval tokens, TOTP secret, security questions, login lockout counters, `last_heartbeat`) |
| `departments` | Organizational unit; `hod_id` (now effectively "IT Head") references a user |

**Relationship:** `users.department_id → departments.id` (many users per department).
A department's `hod_id` points back to a `users.id` - a department "has one" IT Head.

**Role model:** `employee → analyst → team_lead → manager → it_head → admin`
(the role formerly named `hod` was renamed `it_head` - see security changelog).

---

## 2. Event Ingestion

| Table | Purpose |
|-------|---------|
| `raw_events` | Raw CERT-feature rows as received from the Electron Agent (13 columns + timestamp) |
| `normalized_events` | Unified event store across all sources (agent + connectors), with a JSONB `detail` column for source-specific payload |

**Relationship:** both tables reference `users.id`. `normalized_events` is the
canonical cross-source record; `raw_events` is specifically the CERT-feature agent
telemetry that feeds the ML pipeline.

---

## 3. Behavioral Baseline & ML Scoring

| Table | Purpose |
|-------|---------|
| `user_baselines` | Per-user, per-metric 14-day rolling mean/std, recomputed nightly |
| `anomaly_scores` | Per-event XGBoost/LSTM/fused/Isolation-Forest scores (Signal A detail) |
| `risk_scores` | Composite risk output: all 4 signals, the fused composite, the risk band, and an `is_synthetic` flag |
| `event_explanations` | SHAP values + top contributing features per event, tagged by model type |
| `analyst_feedback` | Analyst TP/FP feedback on detections, feeding precision/recall reporting |
| `retrain_logs` | History of model retraining runs and their metrics |

**Relationship:** `anomaly_scores` and `risk_scores` both reference `users.id` and
(where applicable) `event_id`. `risk_scores.is_synthetic = true` is a known data-quality
flag (bug B5, `docs/KNOWN_ISSUES.md`) - any reporting or analysis built on this table
must check that flag before trusting a row.

---

## 4. Alerting, Incidents & Audit

| Table | Purpose |
|-------|---------|
| `alerts` | One row per dispatched alert: user, risk band, message, acknowledgement status |
| `alert_channel_logs` | Per-channel (email/Slack/dashboard) delivery record for each alert |
| `incident_cases` | SOC case management: severity, status, assigned analyst, `mitre_ttps` array |
| `audit_logs` | Immutable, insert-only record of every pipeline decision and analyst action, with a JSONB `detail` column |

**Relationship:** `alerts.user_id → users.id`; `alert_channel_logs.alert_id → alerts.id`
(one alert, many channel attempts); `incident_cases` references both the affected
`user_id` and the assigned `analyst_id`. `audit_logs` references an `actor_id` and a
`target_id`, both FKs into `users.id`, to answer "who did what to whom."

---

## 5. Assets & Connectors

| Table | Purpose |
|-------|---------|
| `asset_registry` | Crown Jewel asset catalog: name, tier (TIER1–4), department, description |
| `connector_configs` | Third-party integration config (Slack, Jira, GDrive, VPN, Gmail, GitLab), credentials encrypted at rest |

**Relationship:** `asset_registry.department_id → departments.id`. Signal D (asset
sensitivity) is resolved against this table by `asset_id` lookup - see
`LOW_LEVEL_DESIGN.md` §1 for the full resolution chain.

---

## 6. File Evidence Vault (M9)

| Table | Purpose |
|-------|---------|
| `storage_entries` | Metadata for files uploaded to the MinIO vault: user, file key, bucket, filename, JSONB metadata |
| `storage_backup_logs` | Backup status tracking per storage entry |

**Relationship:** `storage_entries.user_id → users.id`. The actual file bytes live in
MinIO, not Postgres; these tables are metadata/audit records only.

---

## 7. Electron Agent Auth

| Table | Purpose |
|-------|---------|
| `agent_tokens` | Device-level authentication: `device_id`, `token_hash` (HMAC-SHA256 digest, not plaintext), owning `user_id`, issue timestamp |

See `LOW_LEVEL_DESIGN.md` §3 for the full HMAC validation path and
`../SECRET_MANAGEMENT.md` for secret rotation procedure. Never store a plaintext agent
token or `DB_HMAC_SECRET` value in any documentation file.

---

*Last updated: 2026-12-03*
