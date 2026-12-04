# BTI Platform - Project Scope

This document defines what is in scope, what was built beyond the original proposal, and what
is explicitly out of scope. See `docs/module-implementation-comparison.md` for a line-by-line
proposal-vs-implementation audit that this page summarizes.

## In-scope modules (proposed and implemented)

| Module | Name | Summary |
|---|---|---|
| M1 | Log Ingestion & Identity Monitor | Connectors (VPN, GitLab, Google Drive, Jira, Slack), CERT dataset bulk import, manual CSV/JSON upload, unified PostgreSQL event store, async publish to RabbitMQ |
| M1.1 | Internal Asset Intelligence Layer | 4-tier asset registry (Critical/Confidential/Internal/Public), admin dashboard CRUD, tier enrichment at ingestion (payload field → DB registry lookup by asset ID → keyword mapping → default) |
| M2 | Behavioral Baseline Engine | 14-day rolling mean/σ per user across 7 behavioral dimensions, Z-score deviation (Signal B), nightly recompute, cold-start handling |
| M3 | AI Anomaly Detection Core | XGBoost + LSTM Autoencoder + Isolation Forest, all trained offline on CERT data and loaded at startup for inference only |
| M4 | Dynamic Risk Scoring Engine | 4-signal weighted fusion `R = 0.40A + 0.35B + 0.15C + 0.10D`, admin-tunable weights, risk bands (LOW/MEDIUM/HIGH/CRITICAL) |
| M4.2 | Probabilistic Risk Interpretation | Sigmoid calibration of the raw fused score to a 0–100 display score and probability |
| M5 | Explainable AI Interpreter | SHAP (TreeExplainer / GradientExplainer) top-feature contributions, plain-language narrative, attached to every alert/incident |
| M5.1 | NLP Threat Hunting | Natural-language query interface for analysts to search historical events/risk data |
| M6 | Smart Alert Hub | Email (SMTP) and Slack webhook dispatch on risk thresholds, acknowledgement, manual escalation, time-based auto-escalation |
| M7 | Audit & Compliance Engine | Insert-only PostgreSQL audit log, timestamped, CSV/PDF export, per-record retrieval and filtering |
| M8 | Departmental Risk Heatmap | SQL aggregation of risk by department, color-coded frontend grid, trend view, manual refresh |
| M9 | Secure Evidence/Backup Storage Vault | Electron file-system watcher, backup to S3-compatible object storage (MinIO), RBAC-gated browse/download, insert-only storage audit log |
| - | Authentication & Account Lifecycle | JWT auth, TOTP/MFA (Google Authenticator), security questions, invite → set-password → admin-approval flow, login lockout, heartbeat-based auto-suspension |

## Built beyond the original proposal (bonus scope)

These were added during implementation and strengthen the platform but were not required by
the original FYP proposal:

| Feature | Where implemented |
|---|---|
| MITRE ATT&CK technique (TTP) mapping | `mitre_mapper.py`, surfaced in incident detail and PDF export |
| XGBoost as a third ML model (alongside the proposed Isolation Forest + LSTM) | `xgboost_service.py` |
| PDF forensic incident export (ReportLab) | `incidents.py` export endpoint - currently broken, see Known Issue B1 |
| CSV/PDF report generation suite (incidents, alerts, risk summary, audit) | `reports.py` |
| Storage recovery request workflow (submit → approve/reject → download link) | `storage.py` |
| Electron Agent USB device monitor | `usb-monitor.js` + `usb.py` |
| Gmail connector | `connectors/gmail.py` |
| Analyst feedback loop (true positive / false positive marking) | `anomaly.py` + `AnalystFeedback` model |
| Heartbeat-based forced logout and suspicious-status detection | `heartbeat_monitor.py` |
| Invite/approval account lifecycle, security-question identity challenge, IT Head reactivation panel | October 2026 security hardening pass (see `docs/10_Project_Management/CHANGELOG.md`) |

## Explicitly out of scope

| Item | Note |
|---|---|
| Cloud SaaS / multi-tenant deployment | Platform is designed for single-organization, self-hosted deployment via Docker Compose (Decision D2) |
| Mobile application | No mobile client exists or is planned |
| Linux / macOS endpoint agent | Electron Agent is built and packaged for Windows only (Electron Builder portable target) |
| Built-in TLS termination | No HTTPS is configured by default; a reverse proxy (Nginx/Traefik) must be added for production - see `08_Deployment_Operations/` |
| Multi-tenant billing / subscription management | Not part of the FYP scope; the platform assumes a single deployed organization |
| Real AWS S3 (as opposed to the self-hosted MinIO used for the M9 vault) | MinIO is API-compatible with S3; swapping to AWS S3 is a credential change, not a code change, and was not exercised in this project |
| Changing the ML model family (XGBoost / LSTM Autoencoder / Isolation Forest) or the CERT v4.2/r6.2 training data | Fixed by Decisions D1 and D5 - any change requires full supervisor and team approval plus re-training |

---
*Last updated: 2026-12-03*
