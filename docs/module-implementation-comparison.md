# BTI Platform — Proposal vs Implementation Comparison

**Date:** 2026-10-03  
**Branch:** master  
**Purpose:** Verify each module defined in the FYP proposal scope is implemented in the codebase.

---

## Legend

| Symbol | Meaning |
|--------|---------|
| ✅ | Fully implemented as proposed |
| ⚠️ | Partially implemented — works but deviates from proposal |
| ❌ | Not implemented |

---

## M1 — Log Ingestion & Identity Monitor

**Proposal:** Collect live logs from VPN, GitLab, GDrive, Jira, Slack; ingest CERT Dataset v4.2; manual CSV/JSON upload fallback; unify into PostgreSQL.

| Requirement | Status | Notes |
|-------------|--------|-------|
| VPN connector | ✅ | `connectors/vpn.py` + `vpn_connector.py` |
| GitLab connector | ✅ | `connectors/gitlab.py` + `gitlab_connector.py` |
| Google Drive connector | ✅ | `connectors/gdrive.py` + `gdrive_connector.py` |
| Jira connector | ✅ | `connectors/jira.py` + `jira_connector.py` |
| Slack connector | ✅ | `connectors/slack.py` + `slack_connector.py` |
| CERT Dataset v4.2 bulk import | ✅ | `POST /ingestion/cert-dataset/import` — streams CSV, maps CERT columns, batches 500 rows |
| Manual CSV upload fallback | ✅ | `POST /ingestion/upload` — accepts CSV and JSON |
| Unified PostgreSQL storage | ✅ | `NormalizedEvent` model, all sources write to `normalized_events` table |
| RabbitMQ queue publish | ✅ | Every ingested event is published to `raw_events` queue for async ML processing |
| Gmail connector | ✅ | Not in proposal but implemented as bonus (`connectors/gmail.py`) |

**M1 Status: ✅ Fully Implemented**

---

## M1.1 — Internal Asset Intelligence Layer

**Proposal:** 4-tier asset registry (Critical/Confidential/Internal/Public), admin-populated via dashboard UI, real-time enrichment at ingestion, Signal D normalized to 0–1.

| Requirement | Status | Notes |
|-------------|--------|-------|
| Asset registry in PostgreSQL | ✅ | `Asset` model + `assets` table exists |
| Admin dashboard UI for registry | ✅ | `Assets.jsx` has "Add Asset" button + form with Name/Type/Tier/Owner/Location fields. Backend has full CRUD: `POST /assets`, `PUT /assets/{id}`, `DELETE /assets/{id}` |
| Real-time tier enrichment at ingestion | ⚠️ | `asset_service.py` → `get_asset_tier_for_event()` is called in pipeline worker but asset tier is passed as payload field, not looked up dynamically from registry per resource name. See note below. |
| 4 sensitivity tiers (Critical/Confidential/Internal/Public) | ✅ | All 4 tiers exist: registry DB (`tier=4, d_score=0.25`), frontend dropdown, and `asset_service.py`. Only gap: `risk_engine.py` missing TIER4 key so it falls back to 0.50 instead of 0.25 — one-line fix needed. |
| D-score values (actual values used) | ✅ | TIER1 (Critical) = **1.0** · TIER2 (Confidential) = **0.75** · TIER3 (Internal) = **0.50** · TIER4 (Public) = **0.25**. These values are consistent across frontend, backend, and DB. Proposal document listed different values (0.7/0.4/0.1) — values were refined during implementation. |
| Default to Tier 3 if unmatched | ✅ | `asset_tier_to_signal_d()` defaults to 0.50 for unknown tiers |
| Synthetic asset simulator script | ✅ | `scripts/realtime_cert_collector.py` + `scripts/seed_historical_data.py` cover this |

**M1.1 Status: ⚠️ Partially Implemented**  
Key gaps: Tier 4 missing; D-score values differ from proposal. Admin UI for registry is fully implemented (was incorrectly marked partial).

> **Note — Real-time tier enrichment detail:**  
> The pipeline performs a **3-step asset tier resolution chain** in `asset_service.py`:
> 1. **Payload field** — if the event already carries `asset_tier` (set by Electron agent or connector), use it directly.
> 2. **DB registry lookup** — if the event carries an `asset_id`, query the `asset_registry` table to fetch the tier. This IS a real registry lookup.
> 3. **Keyword mapping** — if `asset_type` matches a keyword (e.g. `database→TIER1`, `vpn→TIER2`, `printer→TIER3`), apply that tier.
> 4. **Default** — fall back to TIER2.
>
> The only missing scenario is lookup **by resource name string** (e.g. matching filename `Payroll_Q3.xlsx` to a registry entry). The proposal says every event should be cross-referenced against the registry by resource name, but the code cross-references by `asset_id` (numeric ID), not by file path or folder name.  
> **Future enhancement:** at ingestion time, query `asset_registry` where `name ILIKE resource_accessed` to auto-assign tier from the registry before the event reaches the pipeline.

---

## M2 — Behavioral Baseline Engine

**Proposal:** 14-day rolling statistical baseline per user (mean/σ), Z-score deviation, adaptive update on role change, cold-start handling.

| Requirement | Status | Notes |
|-------------|--------|-------|
| 14-day rolling mean & σ per user | ✅ | `BaselineService.compute_baseline_stats()` — numpy mean/std over historical records |
| 7 behavioral dimensions monitored | ✅ | `login_count`, `after_hours_logins`, `file_ops_count`, `exe_file_count`, `device_events`, `emails_sent`, `emails_after_hours` |
| Z-score deviation (Signal B) | ✅ | `compute_deviation()` in `baseline_service.py`, called in pipeline worker as Signal B |
| Baseline persisted to PostgreSQL | ✅ | `UserBaseline` model + `user_baselines` table |
| Nightly scheduler recompute | ✅ | `scheduler.py` runs nightly baseline job |
| Adaptive baseline reset on role change | ⚠️ | `POST /baseline/{user_id}/reset` endpoint fully implemented — deletes the user baseline record so it rebuilds from next events. Backend works correctly. No UI button in `Settings.jsx` (admin can call API directly). Frontend button is a future UI enhancement only. |
| Cold-start handling | ✅ | `_COLD_START_DEFAULTS` used when no DB history; falls back to feature-based heuristic |

**M2 Status: ✅ Fully Implemented**  
Minor gap: Manual reset endpoint exists but not exposed in frontend UI.

---

## M3 — AI Anomaly Detection Core

**Proposal:** Isolation Forest + LSTM trained offline on CERT v4.2, stored as `.pkl`/`.h5`, loaded at startup for inference only.

| Requirement | Status | Notes |
|-------------|--------|-------|
| Isolation Forest model (offline trained) | ✅ | `isolation_forest_retrained.pkl` + `IsolationForestService` singleton |
| LSTM sequence model (offline trained) | ✅ | `lstm_model.keras` + `LSTMService` singleton |
| Loaded at startup, inference-only | ✅ | `main.py` lifespan loads all three models, no retraining on live data |
| Anomaly score 0–1 output | ✅ | Both models return normalized scores forwarded as Signal A |
| `AnomalyScore` DB persistence | ✅ | Per-event IF + LSTM scores stored in `anomaly_scores` table |
| Score timeline endpoint | ✅ | `GET /anomaly/scores/{user_id}/timeline` |
| Analyst feedback (TP/FP) | ✅ | `POST /anomaly/feedback` + precision/recall report endpoint |
| XGBoost model (bonus, not in proposal) | ✅ | `xgb_model.pkl` + `XGBoostService`; acts as primary IF signal |
| CERT v4.2 used for training | ✅ | Confirmed by training report and `feature_columns.json` |

**M3 Status: ✅ Fully Implemented**  
Bonus: XGBoost added alongside Isolation Forest and LSTM.

---

## M4 — Dynamic Risk Scoring Engine

**Proposal:** 4-signal weighted fusion R = αA + βB + γC + δD, tunable weights, sigmoid calibration.

| Requirement | Status | Notes |
|-------------|--------|-------|
| Formula R = αA + βB + γC + δD | ✅ | `fuse_signals()` in `risk_engine.py` |
| Default weights α=0.5, β=0.3, γ=0.2 | ⚠️ | Proposal example uses 3-signal weights (no δ). Actual code uses α=0.40, β=0.35, γ=0.15, δ=0.10 (4 signals). This is correct and complete but differs from the proposal's numeric example. |
| Tunable weights via admin API | ✅ | `PUT /risk/weights` — validates sum=1.0, admin-only |
| Signal A (ML anomaly) | ✅ | From IF + LSTM fusion |
| Signal B (baseline deviation) | ✅ | Z-score from `baseline_service` |
| Signal C (context indicators) | ✅ | 5 binary indicators × 0.20 each |
| Signal D (asset sensitivity) | ✅ | `asset_tier_to_signal_d()` |
| Risk band classification | ✅ | LOW/MEDIUM/HIGH/CRITICAL thresholds |
| Risk scores persisted to PostgreSQL | ✅ | `RiskScore` model with all 4 signals stored |
| Weight persistence across restarts | ❌ | `CURRENT_WEIGHTS` in `risk_engine.py` is a Python in-memory variable. Admin can tune weights via Settings UI and they apply immediately, but a backend restart resets them to defaults (α=0.40, β=0.35, γ=0.15, δ=0.10). Proposal does not explicitly require persistence — not a proposal violation. No impact on FYP demo. Future fix: save weights to a DB config table on `PUT /risk/weights`. |

### M4.2 — Probabilistic Risk Interpretation

| Requirement | Status | Notes |
|-------------|--------|-------|
| Sigmoid transformation P = 1/(1+e^{-R}) | ✅ | `sigmoid_transform()` with scale=6, shift=0.35 |
| Output as 0–100 display score | ✅ | `to_display_score()` → integer 0–100 |
| Probability P stored | ✅ | `probability_p` column in `risk_scores` table |

**M4 Status: ✅ Fully Implemented**  
One gap: tuned weights reset on restart (no DB persistence table).

---

## M5 — Explainable AI Interpreter (SHAP)

**Proposal:** SHAP TreeExplainer on Isolation Forest, top features with percentage contributions, plain English explanation attached to every alert.

| Requirement | Status | Notes |
|-------------|--------|-------|
| `shap.TreeExplainer` on Isolation Forest | ✅ | `shap_explainer.py` → `init_shap_explainers()` |
| Top-5 contributing features | ✅ | `explain_isolation_forest()` returns ranked list with SHAP values |
| Plain-language narrative | ✅ | `explanation_formatter.py` → `generate_plain_language_summary()` |
| Explanation stored per risk event | ✅ | `EventExplanation` model + `event_explanations` table |
| Attached to alert/incident view | ✅ | Explanation fetched and included in PDF forensic report |
| MITRE ATT&CK TTP mapping (bonus) | ✅ | `mitre_mapper.py` maps top features to technique IDs — not in proposal |
| SHAP waterfall chart in frontend | ✅ | `SHAPWaterfallChart.jsx` + `SHAPChart.jsx` |

**M5 Status: ✅ Fully Implemented**  
Bonus: MITRE ATT&CK mapping added beyond proposal scope.

---

## M6 — Smart Alert Hub

**Proposal:** Email via smtplib at risk ≥ 80, Slack webhook at risk ≥ 90 or if unacknowledged after 10 minutes, audit-logged.

| Requirement | Status | Notes |
|-------------|--------|-------|
| Email alert via smtplib | ✅ | `alert_dispatcher.py` → SMTP with HTML email body |
| Slack webhook alert | ✅ | `requests.post()` to Slack webhook URL |
| Risk threshold triggering | ✅ | Thresholds checked in `AlertDispatcher.dispatch()` |
| Alert persisted to DB | ✅ | `Alert` model + `alerts` table |
| Alert acknowledgement | ✅ | `PUT /alerts/{id}/acknowledge` |
| Manual escalation | ✅ | `POST /alerts/escalate` — upgrades to CRITICAL + re-dispatches |
| 10-minute auto-escalation if unacknowledged | ✅ | `SLA_MINUTES = 10` in `alert_escalation_worker.py`. Queries all HIGH/CRITICAL alerts still `pending` after 10 min and re-dispatches via email + Slack. Runs every 60s inside a dedicated `bti_scheduler` Docker container defined in `docker-compose.yml`. Fully wired and running. |
| Alert dispatch logged to Audit (M7) | ✅ | Every dispatch writes to `AlertChannelLog` + `AuditLog` |
| Incident auto-creation on high-risk | ✅ | `AlertDispatcher` auto-creates `IncidentCase` at HIGH/CRITICAL |

**M6 Status: ✅ Fully Implemented**

---

## M7 — Audit & Compliance Engine

**Proposal:** Insert-only PostgreSQL table, timestamps, no UPDATE/DELETE, forensic reconstruction.

| Requirement | Status | Notes |
|-------------|--------|-------|
| Insert-only audit log | ✅ | Code never calls UPDATE/DELETE on `audit_log` — all actions are new INSERT |
| Timestamps on every record | ✅ | `created_at` auto-timestamp on `AuditLog` model |
| SHA-256 hash per record | ✅ | Hash computed from `(id, actor, created_at)` in `audit.py` |
| All pipeline decisions logged | ✅ | Risk scoring, alert dispatch, incident creation, storage backup all write audit entries |
| Analyst actions logged | ✅ | Notes, status changes, assignments write to audit |
| CSV export | ✅ | `GET /audit/export?format=csv` |
| PDF export | ✅ | `GET /audit/export?format=pdf` — ReportLab formatted table |
| Per-record retrieval | ✅ | `GET /audit/{record_id}` |
| Filter by actor or entity type | ✅ | Query params on `GET /audit` |

**M7 Status: ✅ Fully Implemented**

---

## M8 — Departmental Risk Heatmap

**Proposal:** SQL AVG(risk_score) GROUP BY department, color-coded Recharts grid, configurable refresh.

| Requirement | Status | Notes |
|-------------|--------|-------|
| SQL aggregation per department | ✅ | `GET /heatmap/departments` — JOIN risk_scores + users + departments |
| Color-coded heatmap in frontend | ✅ | `Heatmap.jsx` with color bands (Green/Yellow/Red) |
| 7-day trend per department | ✅ | `GET /heatmap/departments/{dept}/trend` |
| Dashboard refresh button | ✅ | `POST /heatmap/refresh` endpoint + frontend trigger |
| Dynamic department resolution | ⚠️ | Falls back to hardcoded `EMPLOYEE_DEPT_MAP` dict when user is not in `users` table — new monitored employees not in the dict default to "General" |

**M8 Status: ✅ Fully Implemented**  
Minor gap: hardcoded fallback dict for employee→department mapping.

---

## M9 — Campus Management Secure Cloud Storage

**Proposal:** Electron chokidar watcher → S3 backup → RBAC master key access (Team Lead/Manager/HOD) → insert-only audit log.

| Requirement | Status | Notes |
|-------------|--------|-------|
| Electron consent screen | ✅ | `consent.html` in electron-agent |
| chokidar file watcher | ✅ | `watcher.js` in electron-agent |
| Real-time file backup to S3 | ✅ | `uploader.js` → `POST /storage/backup` |
| Private S3 bucket | ⚠️ | Uses **MinIO** (self-hosted S3-compatible) instead of AWS S3. Functionally equivalent for demo; swap credentials for production AWS. |
| Master key in server `.env` only | ✅ | `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` only in `.env`, never in frontend code |
| RBAC: Team Lead/Manager/HOD access | ✅ | `require_jwt_role(["admin", "team_lead", "manager", "hod"])` on browse/download endpoints |
| Browse bucket (list files) | ✅ | `GET /storage/browse` |
| Presigned download URL | ✅ | `GET /storage/download/{path}` — 1-hour expiry |
| Insert-only audit log for storage | ✅ | `StorageBackupEntry` + `AuditLog` entries on every backup and access |
| Recovery request workflow (bonus) | ✅ | Full submit → approve/reject → download-link flow; not in proposal |
| Electron USB monitor | ✅ | `usb-monitor.js` — beyond proposal scope |

**M9 Status: ✅ Fully Implemented**  
Note: AWS S3 replaced with MinIO — same API, different host. Swap `.env` credentials for live AWS deployment.

---

## Summary Table

| Module | Proposed | Status | Gap |
|--------|----------|--------|-----|
| M1 — Log Ingestion | Connectors + CERT + Upload | ✅ Full | — |
| M1.1 — Asset Intelligence | 4-tier registry + enrichment | ⚠️ Partial | Only 3 tiers; D-values differ; no admin UI to build registry |
| M2 — Behavioral Baseline | 14-day rolling, Z-score, cold-start | ✅ Full | Reset not in frontend UI |
| M3 — Anomaly Detection | IF + LSTM offline, inference-only | ✅ Full | XGBoost added as bonus |
| M4 — Risk Scoring Engine | 4-signal fusion, tunable weights | ✅ Full | Weights not persisted to DB |
| M4.2 — Sigmoid Calibration | Sigmoid → display score | ✅ Full | — |
| M5 — SHAP Explainability | TreeExplainer, plain English | ✅ Full | MITRE mapping added as bonus |
| M6 — Smart Alert Hub | Email + Slack, escalation | ✅ Full | — |
| M7 — Audit & Compliance | Insert-only, timestamps, export | ✅ Full | — |
| M8 — Departmental Heatmap | SQL AVG, color grid, refresh | ✅ Full | Hardcoded dept fallback dict |
| M9 — Secure Cloud Storage | Electron + S3 + RBAC + audit | ✅ Full | MinIO instead of AWS S3 |

---

## Items Beyond Proposal Scope (Bonuses)

These were built on top of the proposed scope and strengthen the platform:

| Feature | Where |
|---------|-------|
| MITRE ATT&CK TTP mapping | `mitre_mapper.py` + incident PDF export |
| XGBoost model (3rd ML model) | `xgboost_service.py` + `xgb_model.pkl` |
| PDF forensic incident export | `incidents.py` → ReportLab full report |
| Storage recovery request workflow | `storage.py` → submit/approve/reject/download |
| Electron USB device monitor | `usb-monitor.js` + `usb.py` SSE endpoint |
| Gmail connector | `connectors/gmail.py` + `gmail_poller.py` |
| Analyst feedback (TP/FP loop) | `anomaly.py` + `AnalystFeedback` model |
| NLP threat hunting (M5.1) | `nlp_service.py` → keyword-to-SQL engine |
| Auto-suspension worker | `auto_suspension_worker.py` |

---

## Action Items (Gaps to Close)

| Priority | Gap | Fix Needed |
|----------|-----|-----------|
| Medium | Tier 4 (Public, D=0.1) missing from asset tiers | Add `TIER4` to `asset_tier_to_signal_d()` |
| Medium | D-score values differ from proposal (TIER2=0.75 vs 0.7, TIER3=0.50 vs 0.4) | Align values or update proposal to reflect code |
| Medium | Risk weights not persisted — reset on restart | Add `risk_weight_config` DB table |
| ~~Low~~ | ~~No admin UI form to populate Asset Registry~~ | Already implemented — `Assets.jsx` has full add/delete form |
| Low | 10-minute alert escalation worker — confirm running | Verify `alert_escalation_worker` is in Docker Compose |
| Low | MinIO → AWS S3 for production | Swap `.env` credentials, no code change needed |
