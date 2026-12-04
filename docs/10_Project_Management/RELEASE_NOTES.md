# BTI Platform - Release Notes

**Snapshot date: 2026-12-03.** This document describes the state of the platform as of this
date, drawn from `docs/DEVELOPMENT_STATUS.md`, `docs/KNOWN_ISSUES.md`, and
`docs/module-implementation-comparison.md`. There is no formal version number or tagged release
in the project's history as documented - this is a point-in-time snapshot, not a numbered
release.

---

## What works end-to-end

- **Ingestion → ML pipeline → risk scoring → alerting → incident/audit trail.** An event
  ingested via the Electron Agent, a connector (VPN, GitLab, Google Drive, Jira, Slack, Gmail),
  or a bulk CERT dataset import flows through: RabbitMQ queueing → XGBoost + LSTM Autoencoder +
  Isolation Forest inference → 4-signal risk fusion (`R = 0.40A + 0.35B + 0.15C + 0.10D`) →
  SHAP explanation + MITRE ATT&CK mapping → alert dispatch (email + Slack) on HIGH/CRITICAL →
  automatic incident case creation on CRITICAL → immutable audit logging at every step.
- **Role-based access control**, enforced at the backend (not just the frontend) across six
  roles: `employee`, `analyst`, `team_lead`, `manager`, `it_head`, `admin`.
- **Account lifecycle and security model**: invite + admin-approval onboarding, TOTP/MFA via
  Google Authenticator, security-question identity challenge, login lockout after failed
  attempts, heartbeat-based forced logout, auto-suspension on sustained CRITICAL risk.
- **Reporting**: PDF and CSV generation for incidents, alerts, risk summaries, and audit export
  (`reports.py`) - though see "Unverified" below regarding current depth confirmation.
- **Departmental risk heatmap**, **Crown Jewel asset registry** with 4-tier sensitivity scoring,
  **third-party connector management**, and a **secure file evidence vault** backed by MinIO.
- **Docker Compose deployment**: all 8 containers (`bti_postgres`, `bti_rabbitmq`, `bti_redis`,
  `bti_minio`, `bti_pgadmin`, `bti_backend`, `bti_worker`, `bti_scheduler`) start and run
  together via `docker compose up --build`.

## Known broken or partial

| Item | Status | Reference |
|------|--------|-----------|
| Incident PDF export | Broken - `ImportError` on every attempt | `docs/KNOWN_ISSUES.md` B1 |
| CORS configuration | Misconfigured for production (`allow_origins=["*"]` + credentials) | `docs/KNOWN_ISSUES.md` B2 |
| JWT secret | Defaults to `"changeme"` if unset - must be overridden in every environment | `docs/KNOWN_ISSUES.md` B3 |
| MinIO presigned URLs | Hardcoded to `localhost:9000` - breaks outside local dev | `docs/KNOWN_ISSUES.md` B4 |
| Risk endpoint | Can silently serve fabricated (`is_synthetic: true`) data with no UI warning | `docs/KNOWN_ISSUES.md` B5 |
| Test suite | 17+ files in `backend/tests/`; which contain real assertions vs. placeholders is unverified | `docs/KNOWN_ISSUES.md` B6 |
| Risk-engine weights | Tunable via admin API but stored in-memory only - reset on every backend restart | `docs/module-implementation-comparison.md` M4 |
| Departmental heatmap | Falls back to a hardcoded department map for users not yet in the `users` table | `docs/module-implementation-comparison.md` M8 |
| Asset sensitivity tiers | Tier 4 (Public) missing from the risk engine's tier-to-signal mapping; D-score values differ slightly from the original proposal | `docs/module-implementation-comparison.md` M1.1, M4 |
| Reports, Model Retrain, Agent Management | Endpoint and frontend files exist; implementation depth not independently confirmed as of the 2026-11-16 audit | `docs/DEVELOPMENT_STATUS.md` |
| `FileScanHistory.jsx` | Exists; its purpose is not documented | `docs/DEVELOPMENT_STATUS.md` |

## Known ML performance limitation

Per `docs/MODEL_EVALUATION.md`, the LSTM Autoencoder and Isolation Forest models - which
together drive 40% of the composite risk score via Signal A, with LSTM weighted at 90% within
that signal - have very low precision/recall at their current operating thresholds against
extreme class imbalance. Isolation Forest in particular achieved recall = 0 (caught zero actual
insiders) on its evaluation set despite the highest raw ROC-AUC of the three models. XGBoost is
the only one of the three with usable precision/recall. This is a known, evaluated limitation,
not a hypothetical risk - see `docs/10_Project_Management/RISK_REGISTER.md` R7 for the fuller
treatment.

## Explicitly out of scope for this snapshot

- **No HTTPS.** All traffic is unencrypted; a reverse proxy with TLS termination is a documented
  production requirement (`SETUP.md` Section 10) but not present in this snapshot.
- **Windows-only Electron Agent.** The endpoint agent is built with Electron Builder's portable
  target for Windows only; there is no Linux/Mac agent.
- **No CI/CD pipeline.** Builds, tests, and deployments documented in `SETUP.md` are manual
  (`docker compose up --build`, `docker cp` + `docker restart` for Windows volume-mount
  limitations, manual `alembic upgrade head`).
- **No centralized monitoring or log aggregation.** Operational visibility is limited to
  `docker compose logs`, RabbitMQ's own management UI, and the application's own audit trail -
  there is no external APM, metrics, or alerting-on-infrastructure-health layer.
- **Default credentials in Docker Compose** (`minioadmin` / `minioadminpassword`,
  `bti_secret_123`) are explicitly documented as dev-only and must be changed before any
  production use (`SETUP.md` Section 10, `DEMO_GUIDE.md` "Known limitations").

---

*Last updated: 2026-12-03*
