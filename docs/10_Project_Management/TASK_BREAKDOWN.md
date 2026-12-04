# BTI Platform - Task Breakdown (WBS)

A work-breakdown structure by module, cross-referencing the authoritative status table in
`docs/DEVELOPMENT_STATUS.md`. Status symbols match that document: ✅ Complete | ⚠️ Complete with
issues | 🔧 Partial | ❌ Broken | ❓ Unverified.

This file adds no new status claims beyond what `docs/DEVELOPMENT_STATUS.md` and
`docs/module-implementation-comparison.md` already establish - it organizes their findings into
actionable, ownable tasks.

---

## M1 - Ingestion (Owner: Kashif) - ✅ Complete

- [x] Connector implementations: VPN, GitLab, Google Drive, Jira, Slack, Gmail (bonus)
- [x] CERT Dataset v4.2 bulk import endpoint
- [x] Manual CSV/JSON upload fallback
- [x] Unified `NormalizedEvent` storage in PostgreSQL
- [x] RabbitMQ publish on ingest
- No open tasks recorded.

## M1.1 - Asset Intelligence Layer - ⚠️ Partial

- [x] Asset registry (`Asset` model, `assets` table) with full CRUD and admin UI (`Assets.jsx`)
- [x] 3-step tier resolution chain (payload field → DB registry lookup by `asset_id` → keyword
      mapping → default)
- [ ] **Open:** Tier 4 (Public, D=0.25) missing from `risk_engine.py`'s tier-to-signal mapping -
      falls back to 0.50 instead. One-line fix, not yet applied.
- [ ] **Open:** D-score values differ from the original proposal (TIER2 0.75 vs proposed 0.7,
      TIER3 0.50 vs proposed 0.4) - needs a decision on whether to realign values or update the
      proposal document to match the implementation.
- [ ] **Future enhancement (not a defect):** resource-name string matching against the asset
      registry at ingestion time (e.g. matching a filename to a registry entry), as distinct
      from the current `asset_id`-based lookup.

## M2 - Behavioral Baseline (Owner: Kashif) - ✅ Complete

- [x] 14-day rolling mean/σ per user across 7 behavioral dimensions
- [x] Z-score deviation (Signal B)
- [x] Nightly scheduler recompute
- [x] Cold-start handling
- [ ] **Open:** manual baseline-reset endpoint (`POST /baseline/{user_id}/reset`) exists and
      works but has no frontend button in `Settings.jsx` - minor UI gap, not a backend defect.

## M3 - Anomaly Detection (Owner: Abdul Moueed) - ✅ Complete

- [x] XGBoost, LSTM Autoencoder, Isolation Forest - all offline-trained, inference-only at
      runtime, all 7 artifact files verified present in `ml_artifacts/`
- [x] Anomaly score persistence (`anomaly_scores` table)
- [x] Score timeline endpoint
- [x] Analyst feedback loop (TP/FP)
- [ ] **Open (B6, shared with QA):** confirm which of `test_anomaly.py`, `test_xgboost.py`,
      `test_ml_inference.py`, `test_anomaly_benchmark.py` contain real assertions vs. placeholder
      content.

## M4 - Risk Engine (Owner: Abdul Moueed) - ⚠️ Complete with issues

- [x] 4-signal fusion `R = 0.40A + 0.35B + 0.15C + 0.10D`, sigmoid calibration, tunable weights
      via admin API
- [ ] **Open (B5):** `/risk/scores` can silently return `is_synthetic: true` with fabricated
      values - analysts are not warned in the UI. See `docs/KNOWN_ISSUES.md` B5.
- [ ] **Open:** tuned weights are an in-memory Python variable (`CURRENT_WEIGHTS`) - reset to
      defaults on every backend restart. Needs a DB-backed config table.
- [ ] **Open (B6):** verify `test_risk.py`, `test_risk_regression.py`, `test_risk_day7.py`.

## M5 - SHAP Explainability (Owner: Abdul Moueed) - ✅ Complete

- [x] TreeExplainer / GradientExplainer, top contributing features, plain-language narrative
- [x] MITRE ATT&CK TTP mapping (bonus, beyond proposal)
- [ ] **Open (B6):** verify `test_explain.py`.

## M5.1 - NLP Threat Hunt (Owner: Abdul Moueed) - ✅ Complete

- [x] Keyword-to-SQL hunting engine, `Hunt.jsx` frontend
- No dedicated test file identified - not flagged as a gap in `docs/DEVELOPMENT_STATUS.md`, but
  also not covered by B6's verification list; worth confirming test coverage exists at all.

## M6 - Alert Dispatch (Owner: Hamza) - ✅ Complete

- [x] SMTP email + Slack webhook dispatch, 10-minute SLA auto-escalation worker, incident
      auto-creation on HIGH/CRITICAL, all dispatches logged to audit
- [ ] **Open (B6):** verify `test_alerts.py`.
- [ ] **Open (low priority, per `docs/module-implementation-comparison.md`):** confirm the
      alert-escalation worker is actually present and scheduled in `docker-compose.yml` in the
      current branch state.

## M7 - Audit Trail (Owner: Hamza) - ✅ Complete

- [x] Insert-only log, timestamps, SHA-256 record hash, CSV/PDF export, per-record retrieval,
      filtering by actor/entity
- [ ] **Open (B6):** verify `test_audit.py`.

## M8 - Departmental Heatmap (Owner: unassigned) - ✅ Complete

- [x] SQL aggregation per department, color-coded `Heatmap.jsx`, 7-day trend, refresh endpoint
- [ ] **Open:** falls back to a hardcoded `EMPLOYEE_DEPT_MAP` dict when a monitored user isn't
      in the `users` table - new employees default to "General." Needs a decision on whether to
      replace the hardcoded map or accept it as a known limitation.

## M9 - Storage / Secure File Vault (Owner: Hamza) - ⚠️ Complete with issues

- [x] Electron consent screen, chokidar watcher, upload to MinIO (self-hosted S3-compatible,
      swapped in for the proposal's AWS S3 - same API), RBAC on browse/download, insert-only
      audit logging, recovery-request workflow (bonus)
- [ ] **Open (B4):** presigned download URLs hardcode `localhost:9000` instead of reading
      `MINIO_ENDPOINT`/`MINIO_PUBLIC_ENDPOINT` from config - breaks outside local dev. See
      `docs/KNOWN_ISSUES.md` B4 and `SETUP.md` Section 7 for the intended config-driven fix.

## Auth + TOTP/MFA (Owner: Kashif) - ✅ Complete

- [x] JWT bearer auth, bcrypt password hashing, TOTP/MFA (Google Authenticator), security
      questions, account lifecycle, invite + approval flow, login lockout, auto-suspension,
      heartbeat monitoring - see the project-root `CHANGELOG.md` for the full 2026-10-10 detail
- [ ] **Open (B2):** `app/main.py` CORS config combines `allow_origins=["*"]` with
      `allow_credentials=True`, which browsers reject. Will affect production auth.
- [ ] **Open (B3):** `JWT_SECRET_KEY` defaults to `"changeme"` if unset in environment - should
      be a required (non-defaulted) setting so the app fails to start instead.

## Incidents (Owner: unassigned, adjacent to M6/M7) - ⚠️ Complete with issues

- [x] Case list, detail view, status transitions, MITRE TTP display
- [ ] **Open (B1):** PDF export crashes with `ImportError` - `_synthetic_fallback` is imported in
      `incidents.py` (~line 443) but does not exist. See `docs/KNOWN_ISSUES.md` B1.
- [ ] **Open (B6):** verify `test_incidents.py`.

## Reports - ❓ Unverified

- [x] Endpoint file (`reports.py`) and frontend page (`Reports.jsx`) exist.
- [ ] **Open:** confirm implementation depth - per `docs/DEVELOPMENT_STATUS.md` this is listed
      as "files exist; implementation depth unverified." Note: the project-root `CHANGELOG.md`
      describes a concrete `reports.py` with four working PDF/CSV endpoints as of 2026-10-10 -
      whoever owns this verification task should reconcile that changelog entry against the
      current branch before treating "unverified" as still accurate.

## Model Retrain - ❓ Unverified

- [x] `retrain.py` endpoint and `retrain_service.py` exist.
- [ ] **Open:** confirm implementation depth and whether retraining has ever actually been
      triggered end-to-end.

## Agent Management - ❓ Unverified

- [x] `agent.py` endpoint and `AgentDownload.jsx` frontend page exist; `test_electron_agent.py`
      present.
- [ ] **Open:** confirm implementation depth.

## FileScanHistory.jsx - ❓ Unverified

- [ ] **Open:** purpose of this page is not documented anywhere in the current record; read the
      file and its backing endpoint(s) to determine what it does and record the finding in
      `docs/DEVELOPMENT_STATUS.md`.

## Cross-cutting: Test Suite (B6) - ❓ Unverified

`backend/tests/` contains 17+ files. The verification task that spans every module above is the
same task repeated: open each test file and confirm it has real assertions, not placeholder
content, including `test_day10.py`, `test_day12.py`, `test_day13.py`, and
`test_zara_scenario.py`, whose names don't map to a specific module and should be identified
during the same pass.

---

*Last updated: 2026-12-03*
