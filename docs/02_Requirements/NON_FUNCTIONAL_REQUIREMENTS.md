# BTI Platform - Non-Functional Requirements

## 1. Performance

| ID | Requirement | Evidence |
|----|-------------|----------|
| NFR-001 | The ingestion HTTP layer must never block on ML inference | `POST /ingestion/events` persists the event and publishes to RabbitMQ, returning `202 Accepted` immediately; the ML pipeline runs in the separate `bti_worker` container (Decision D6) |
| NFR-002 | Model loading happens once, at process startup, not per-request | All three ML models (XGBoost, LSTM, Isolation Forest) are loaded in the FastAPI lifespan handler in `main.py` |
| NFR-003 | Backend startup completes within roughly 30 seconds including ML model load | Observed and documented in `DEMO_GUIDE.md` |

## 2. Reliability & Data Integrity

| ID | Requirement | Evidence |
|----|-------------|----------|
| NFR-004 | No ingested event may be silently lost if RabbitMQ is temporarily unavailable | Transactional outbox pattern: event + outbox row written in the same DB transaction; a scheduler retries unpublished outbox rows every 30 seconds |
| NFR-005 | Re-delivery of the same event must not create duplicate records | Event-level idempotency (EPR - Event Processing Record) keyed on `event_id` |
| NFR-006 | The audit trail must be tamper-evident and append-only | No code path issues `UPDATE`/`DELETE` against `audit_logs`; each row carries a SHA-256 hash derived from `(id, actor, created_at)` |
| NFR-007 | Backend failures must not corrupt the agent's local work queue | Electron Agent persists a local `bti-queue.jsonl`; failed uploads retry up to 4 times with exponential backoff (1s/2s/4s/8s) before marking `completed_no_backup` |

## 3. Availability & Scheduling

| ID | Requirement | Evidence |
|----|-------------|----------|
| NFR-008 | User behavioral baselines must stay current without manual intervention | APScheduler nightly job (00:00 UTC) recomputes all baselines |
| NFR-009 | Unacknowledged high-severity alerts must not go unnoticed indefinitely | A 60-second scheduler loop checks SLA escalation and auto-suspension windows |
| NFR-010 | Agents that stop reporting must be detected | Heartbeat monitor: 30-minute grace period triggers an IT Head/Admin alert; 60-minute silence forces logout and flags the account `suspicious` |

## 4. Explainability

| ID | Requirement | Evidence |
|----|-------------|----------|
| NFR-011 | Every scored event must be explainable in terms analysts can act on, not just a bare numeric score | SHAP TreeExplainer/GradientExplainer top-5 features + plain-language narrative + MITRE ATT&CK technique mapping, attached to every alert/incident |

## 5. Security

Full detail lives in `../07_Security/` - this NFR list only cross-references the
security requirements that have system-wide quality implications:

- Authentication is JWT Bearer with optional TOTP second factor (see
  `../07_Security/AUTHENTICATION_AUTHORIZATION.md`)
- Role-based access control is enforced **at the backend**, not just hidden in the
  frontend UI - verified directly in `DEMO_GUIDE.md` Step 10 (an employee JWT against a
  manager-only endpoint returns 403 regardless of frontend routing)
- Agent tokens are stored as HMAC-SHA256 digests, never plaintext, per
  `../../docs/SECRET_MANAGEMENT.md`

## 6. Portability / Deployment

| ID | Requirement | Evidence |
|----|-------------|----------|
| NFR-012 | The entire platform must run without a paid cloud provider | All infrastructure (PostgreSQL+TimescaleDB, RabbitMQ, Redis, MinIO) runs via `docker compose up` (Decision D2) - matches the SME affordability goal in the project proposal |
| NFR-013 | MinIO must be swappable for AWS S3 in production with no code change | MinIO is accessed via the S3-compatible API; only `.env` credentials/endpoint change |

## 7. Known Weaknesses and Constraints (stated honestly, not hidden)

| ID | Weakness | Impact |
|----|----------|--------|
| NFR-014 | Extreme class imbalance in the training data (insider ratio ~0.005%–4.7% depending on dataset version) | LSTM Autoencoder and Isolation Forest both show very low precision/recall at their chosen thresholds despite respectable ROC-AUC (see `../../docs/MODEL_EVALUATION.md`); XGBoost is the only model with usable precision/recall (~22% / ~47%) |
| NFR-015 | No HTTPS termination is built into the stack | All traffic is unencrypted by default; production deployment must add a reverse proxy (Nginx/Traefik) for TLS - documented in `SETUP.md` Section 10 |
| NFR-016 | The Electron Agent only runs on Windows | Built with Electron Builder's portable target; no Linux/macOS build exists |
| NFR-017 | Email and Slack alerting silently no-op when credentials are not configured | No error is raised; alerts simply aren't delivered externally if `SMTP_USER`/`SMTP_PASSWORD`/Slack webhook are unset - dashboard alerts still fire |
| NFR-018 | Local vs. container ML library version drift | scikit-learn 1.5.2 locally vs 1.6.1 in Docker causes slightly different calibration; the Docker environment is the one tests are validated against |
| NFR-019 | Tuned risk-fusion weights are not persisted | A backend restart resets `PUT /risk/weights` changes to the hardcoded defaults (0.40/0.35/0.15/0.10) |
| NFR-020 | CORS, JWT secret default, and MinIO presigned-URL host are known hardening gaps | See Bugs B2, B3, B4 in `../../docs/KNOWN_ISSUES.md` - all **must** be fixed before any non-local deployment |

## 8. Testability

| ID | Requirement | Evidence |
|----|-------------|----------|
| NFR-021 | Core backend logic must be unit-testable without live infrastructure | `pytest` suite (`test_token_hashing.py`, `test_epr_consumer.py`, `test_phase4b_outbox.py`, `test_publish_outbox.py`, `test_phase4a_fixes.py`, `test_auth_lockdown.py`, `test_event_idempotency.py`) runs isolated - 182 passed / 9 skipped expected, per `SETUP.md` |
| NFR-022 | The Electron Agent must have scenario-level regression tests | 16+ Node test scripts under `electron-agent/tests/` covering retry, backup failure, chokidar ignore rules, scanner fallback, network failure, shutdown recovery, USB monitoring, VPN extension detection |
| NFR-023 | Frontend smoke tests must exercise real role-gated flows | Playwright e2e suite (`frontend/tests/e2e`) against a running backend+frontend |

---

*Last updated: 2026-12-03*
