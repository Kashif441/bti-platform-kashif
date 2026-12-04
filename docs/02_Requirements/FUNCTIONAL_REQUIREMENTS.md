# BTI Platform - Functional Requirements

Status legend: **Implemented** | **Partial** | **Not implemented**. Status reflects the
verified codebase state recorded in `../../docs/module-implementation-comparison.md` and
`../../CLAUDE.md`, not the original proposal text.

---

## M1 - Log Ingestion & Identity Monitor

| ID | Requirement | Status |
|----|-------------|--------|
| FR-001 | Receive hourly behavioral telemetry from the Electron Agent via `POST /ingestion/events`, authenticated by per-device HMAC-hashed agent token | Implemented |
| FR-002 | Collect events from VPN, GitLab, Google Drive, Jira, and Slack connectors | Implemented |
| FR-003 | Collect events from a Gmail connector (beyond original proposal scope) | Implemented |
| FR-004 | Bulk-import the CERT Insider Threat Dataset v4.2 via `POST /ingestion/cert-dataset/import`, streamed and batched | Implemented |
| FR-005 | Accept manual CSV/JSON upload as an ingestion fallback via `POST /ingestion/upload` | Implemented |
| FR-006 | Normalize all ingested events into a single `normalized_events` table regardless of source | Implemented |
| FR-007 | Publish every ingested event to the RabbitMQ `raw_events` queue for asynchronous ML processing | Implemented |
| FR-008 | Persist ingestion atomically with outbox publish (transactional outbox) so no event is lost if RabbitMQ is briefly unavailable | Implemented |
| FR-009 | De-duplicate events carrying the same `event_id` (idempotent ingestion) | Implemented |

## M1.1 - Internal Asset Intelligence Layer

| ID | Requirement | Status |
|----|-------------|--------|
| FR-010 | Maintain a Crown Jewel asset registry in PostgreSQL with sensitivity tier per asset | Implemented |
| FR-011 | Provide an admin dashboard UI (`Assets.jsx`) for full CRUD on the asset registry | Implemented |
| FR-012 | Support 4 sensitivity tiers (Critical/Confidential/Internal/Public) mapped to Signal D values | Partial - TIER4 key was missing from `risk_engine.py` at last audit, falling back to 0.50 instead of 0.25; one-line fix pending |
| FR-013 | Resolve asset tier at ingestion time via a 4-step chain: payload field → DB lookup by `asset_id` → keyword mapping → default | Partial - lookup by resource/file name string (not just numeric `asset_id`) is not implemented; proposal expected name-based cross-reference |
| FR-014 | Default unmatched assets to TIER3 (0.50) | Implemented |

## M2 - Behavioral Baseline Engine

| ID | Requirement | Status |
|----|-------------|--------|
| FR-015 | Compute a 14-day rolling mean/standard-deviation baseline per user across 7 behavioral dimensions | Implemented |
| FR-016 | Compute Signal B as a normalized z-score deviation from the user's baseline | Implemented |
| FR-017 | Persist baselines to PostgreSQL (`user_baselines`) | Implemented |
| FR-018 | Recompute all baselines nightly via APScheduler (00:00 UTC) | Implemented |
| FR-019 | Provide a manual baseline reset endpoint (`POST /baseline/{user_id}/reset`) for role changes | Partial - backend endpoint works; no frontend button in `Settings.jsx` |
| FR-020 | Apply cold-start defaults when a user has no history yet | Implemented |

## M3 - AI Anomaly Detection Core

| ID | Requirement | Status |
|----|-------------|--------|
| FR-021 | Run an offline-trained Isolation Forest model, loaded at startup, inference-only | Implemented |
| FR-022 | Run an offline-trained LSTM Autoencoder over a 10-day feature sequence, inference-only | Implemented |
| FR-023 | Run an offline-trained XGBoost classifier (bonus, beyond proposal) as the primary supervised signal | Implemented |
| FR-024 | Produce a normalized 0–1 anomaly score (Signal A) from model fusion | Implemented |
| FR-025 | Persist per-event anomaly scores (XGB/LSTM/fused/IF) to `anomaly_scores` | Implemented |
| FR-026 | Expose a per-user anomaly score timeline (`GET /anomaly/scores/{user_id}/timeline`) | Implemented |
| FR-027 | Accept analyst true-positive/false-positive feedback on detections (`POST /anomaly/feedback`) | Implemented |

## M4 - Dynamic Risk Scoring Engine

| ID | Requirement | Status |
|----|-------------|--------|
| FR-028 | Fuse Signals A–D into a composite risk score `R = 0.40A + 0.35B + 0.15C + 0.10D` | Implemented |
| FR-029 | Allow admin tuning of fusion weights via `PUT /risk/weights`, validated to sum to 1.0 | Implemented |
| FR-030 | Persist tuned weights across backend restarts | **Not implemented** - weights are an in-memory Python variable; restart resets to defaults. Not a proposal requirement, but a known limitation |
| FR-031 | Classify the composite score into LOW/MEDIUM/HIGH/CRITICAL bands | Implemented |
| FR-032 | Persist all 4 signals plus the composite score and band to `risk_scores` | Implemented |

## M4.2 - Probabilistic Risk Interpretation

| ID | Requirement | Status |
|----|-------------|--------|
| FR-033 | Apply a sigmoid transform (`scale=6, shift=0.35`) to produce a calibrated probability | Implemented |
| FR-034 | Expose the probability as a 0–100 display score | Implemented |

## M5 - Explainable AI Interpreter

| ID | Requirement | Status |
|----|-------------|--------|
| FR-035 | Generate SHAP TreeExplainer values for Isolation-Forest-driven scores | Implemented |
| FR-036 | Return the top-5 contributing features with their SHAP contributions per event | Implemented |
| FR-037 | Generate a plain-language narrative explanation for each scored event | Implemented |
| FR-038 | Persist explanations per event (`event_explanations`) and attach them to incident/alert views, including PDF export | Implemented |
| FR-039 | Map top contributing features to MITRE ATT&CK technique IDs (bonus, beyond proposal) | Implemented |
| FR-040 | Render a SHAP waterfall chart in the frontend | Implemented |

## M5.1 - NLP Threat Hunting

| ID | Requirement | Status |
|----|-------------|--------|
| FR-041 | Accept a natural-language hunting query (`POST /hunt/query`) and translate it to a structured search | Implemented |
| FR-042 | List past hunt results (`GET /hunt/results`) | Implemented |

## M6 - Smart Alert Hub

| ID | Requirement | Status |
|----|-------------|--------|
| FR-043 | Dispatch email alerts via SMTP on HIGH/CRITICAL risk | Implemented (no-ops silently if SMTP credentials are unset) |
| FR-044 | Dispatch Slack alerts via webhook on HIGH/CRITICAL risk | Implemented (no-ops silently if webhook URL is unset) |
| FR-045 | Persist alerts and per-channel dispatch logs | Implemented |
| FR-046 | Allow analyst acknowledgement of an alert, stopping its SLA timer | Implemented |
| FR-047 | Allow manual escalation of an alert to CRITICAL with re-dispatch | Implemented |
| FR-048 | Auto-escalate unacknowledged HIGH/CRITICAL alerts after a configured SLA window, checked every 60s | Implemented |
| FR-049 | Auto-create a SOC incident case when an alert reaches CRITICAL | Implemented |
| FR-050 | Log every alert dispatch to the immutable audit trail | Implemented |

## M7 - Audit & Compliance Engine

| ID | Requirement | Status |
|----|-------------|--------|
| FR-051 | Record every pipeline decision, analyst action, and admin action as an insert-only audit log row | Implemented |
| FR-052 | Compute a SHA-256 hash per audit record for tamper evidence | Implemented |
| FR-053 | Never UPDATE or DELETE an audit row | Implemented |
| FR-054 | Export the audit trail as CSV and PDF, filterable by actor/entity/date | Implemented |
| FR-055 | Retrieve a single audit record by ID | Implemented |

## M8 - Departmental Risk Heatmap

| ID | Requirement | Status |
|----|-------------|--------|
| FR-056 | Aggregate average risk score per department (`GET /heatmap/departments`) | Implemented |
| FR-057 | Render a color-coded heatmap grid in the frontend | Implemented |
| FR-058 | Show a 7-day risk trend per department | Implemented |
| FR-059 | Provide a manual refresh trigger (`POST /heatmap/refresh`) | Implemented |
| FR-060 | Resolve each user's department dynamically from the `departments` table | Partial - falls back to a hardcoded `EMPLOYEE_DEPT_MAP` dict for users not yet registered, defaulting to "General" |

## M9 - Secure Evidence / File Vault

| ID | Requirement | Status |
|----|-------------|--------|
| FR-061 | Watch monitored folders on the endpoint and back up new/changed files in real time | Implemented (Electron `watcher.js` + `uploader.js`) |
| FR-062 | Store backed-up files in a private, S3-compatible object store (MinIO) | Implemented - MinIO substitutes for AWS S3; proposal named AWS S3 specifically |
| FR-063 | Keep storage master credentials server-side only, never shipped to frontend or agent | Implemented |
| FR-064 | Restrict vault browse/download to Team Lead, Manager, HOD/IT-Head, Admin roles (plus employee's own files) | Implemented |
| FR-065 | TOTP-gate employee access to their own vault files, with a time-limited vault session | Implemented |
| FR-066 | Issue presigned, time-limited download URLs | Implemented, but see FR-NFR note - URL host is hardcoded to `localhost:9000` (Bug B4), breaking non-local deployments |
| FR-067 | Log every vault open/download/backup to the audit trail | Implemented |
| FR-068 | Support a file-recovery request workflow: submit → approve/reject → download link (bonus, beyond proposal) | Implemented |

## Authentication, Account Lifecycle, and MFA

| ID | Requirement | Status |
|----|-------------|--------|
| FR-069 | Authenticate via email/password with bcrypt password hashing, issuing JWT access + refresh tokens | Implemented |
| FR-070 | Enforce TOTP (Google Authenticator) as a second factor when enrolled | Implemented |
| FR-071 | Manage account lifecycle states: `pending_invite` → `pending_approval` → `active`, plus `suspended`, `under_review`, `suspicious` | Implemented |
| FR-072 | Restrict user creation (invite issuance) to IT Head and Admin roles; require Admin approval before activation | Implemented |
| FR-073 | Lock login after 5 failed attempts for 15 minutes | Implemented |
| FR-074 | Require 3 security questions per user; use them to let a suspended user request re-review | Implemented |
| FR-075 | Auto-suspend a user after sustained CRITICAL risk, with an IT-Head notification window before the hard suspend | Implemented |
| FR-076 | Force-logout and mark a user `suspicious` if their agent heartbeat stops for an extended period | Implemented |
| FR-077 | Enforce 6 roles with a strict hierarchy: employee < analyst < team_lead < manager < it_head (formerly `hod`) < admin | Implemented |

## Reports, Retrain, Agent Management

| ID | Requirement | Status |
|----|-------------|--------|
| FR-078 | Generate PDF reports for incidents, alerts, and risk summary, and a CSV audit export, for Manager+ roles | Implemented |
| FR-079 | Export a single incident as a forensic PDF including SHAP/MITRE context | **Not implemented** - Bug B1: `ImportError` on `_synthetic_fallback` crashes this endpoint |
| FR-080 | Trigger ML model retraining via `retrain.py`/`retrain_service.py` | Implemented, depth of retraining logic not independently re-verified since original audit |
| FR-081 | Allow users to download a per-user Electron Agent build with a provisioned token | Implemented |

---

*Last updated: 2026-12-03*
