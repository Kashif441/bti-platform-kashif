# BTI — 15-Day Aggressive MVP Sprint Plan
**3 Developers · 4–5 Hours/Day · Full End-to-End MVP**
Start Date: Day 1 (fill in your actual date)

---

## Ground Rules

- **Daily sync:** 15-minute standup every morning — what did you finish, what are you doing today, is anything blocked?
- **Shared repo:** Everyone works on `main` via feature branches. Merge at end of each day.
- **No scope creep:** If something is not in this plan, it goes to the backlog. Ship MVP first.
- **Priority order:** Backend pipeline first → then frontend pages. A working API with no UI beats a beautiful UI with no backend.
- **Blocker rule:** If you are stuck for more than 45 minutes, immediately message the team. Don't waste a full day.

---

## Developer Abbreviations
- **K** = M. Kashif Saleem (M1, M1.1, M2, M8, Auth)
- **M** = Abdul Moueed Ahmad (M3, M4, M4.2, M5) ← You
- **H** = Hamza Irshad (M6, M7, M9, Incidents)

---

## Pre-Sprint Checklist (Do before Day 1)

- [ ] Create GitHub repo `bti-platform` — set up branch protection on `main`
- [ ] Create folder skeleton from execution document Section 1 (just empty files/folders)
- [ ] Install Docker Desktop on all three machines
- [ ] Download CERT Insider Threat Dataset v4.2 CSVs — share via Google Drive
- [ ] Everyone clones the repo and runs `docker-compose up` (even if it just starts postgres + rabbitmq + redis)
- [ ] **M specifically:** Set up Jupyter/VSCode with scikit-learn, tensorflow, shap, pandas — confirm CERT CSVs load

---

## Phase 1 — Foundation (Days 1–3)
*Goal: Repo runs, database exists, auth works, audit log exists, ML training begins*

---

### Day 1 — Monorepo Setup + Database + Auth Skeleton

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Create `docker-compose.yml` with postgres (TimescaleDB), rabbitmq, redis services. 2. Create `backend/app/core/config.py` (pydantic BaseSettings reading .env). 3. Create `backend/app/core/database.py` (SQLAlchemy engine + get_db()). 4. Write Alembic migration 001: `users` and `departments` tables. | `docker-compose up` starts postgres + rabbit + redis. `alembic upgrade head` creates users/departments. |
| **M** | 1. Open `ml/notebooks/M3_EDA_Feature_Engineering.ipynb`. 2. Load all 5 CERT v4.2 CSVs (logon, file, http, device, email) into pandas DataFrames. 3. Explore columns, check nulls, understand data shape. 4. Write a function that builds the 15-feature vector for one user session window from these CSVs. | Notebook runs end-to-end. 15-feature vector confirmed derivable from CERT data. |
| **H** | 1. Write Alembic migration 002: `audit_log` table (insert-only). 2. Implement `backend/app/services/audit_service.py` with `write_audit(actor, action, entity_type, entity_id, detail)`. 3. Apply `REVOKE UPDATE, DELETE ON audit_log FROM app_role` in migration. 4. Write one pytest to confirm DELETE is rejected at DB level. | `write_audit()` works and is import-ready for all other modules. |

**End of Day 1 sync:** K shares docker-compose + DB connection string. H shares `write_audit()` import path. M shares notebook with feature vector function.

---

### Day 2 — Auth/RBAC + Asset Registry + CERT Feature Engineering

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Implement `backend/app/core/security.py` — `create_access_token()`, `verify_token()`, `get_current_user()`, `require_role()`. 2. Implement `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me` in `auth.py`. 3. Alembic migration 003: `asset_registry` table. 4. Implement `asset_service.py` — `enrich_event_with_tier()` and `resolve_or_default_tier()`. | JWT login works. `require_role()` dependency ready for all modules to import. Asset tier lookup working. |
| **M** | 1. From yesterday's notebook: clean + engineer all 15 features across the full CERT dataset. 2. Fit `StandardScaler` on the feature matrix. 3. Begin training `IsolationForest(n_estimators=200, contamination=0.05, random_state=42)`. 4. Save `scaler.pkl` and `isolation_forest.pkl` to `ml_artifacts/`. | Isolation Forest trained and saved. `scaler.pkl` saved. Record precision score on held-out CERT scenarios (target > 0.80). |
| **H** | 1. Alembic migration 004: `raw_events` and `normalized_events` tables. 2. Alembic migration 005: `storage_backup_log` table. 3. Implement `GET /audit`, `GET /audit/{record_id}`, `POST /audit/log` endpoints. 4. Write pytest: `write_audit()` inserts; confirm UPDATE raises exception. | Audit endpoints working. Migrations for events tables ready for K to use tomorrow. |

**End of Day 2 sync:** K shares `require_role()` usage example. M shares isolation forest precision score. H confirms `write_audit()` is fully tested and ready.

---

### Day 3 — M1 Log Ingestion + LSTM Training + M9 S3 Setup

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Stand up RabbitMQ exchange `log_events` in docker-compose. 2. Implement `ingestion_service.normalize_event()`. 3. Implement all 5 connector webhook endpoints (vpn, gitlab, gdrive, jira, slack) — thin validators that write to `raw_events` and publish to queue. 4. Implement `log_consumer.py` — reads from queue, calls `normalize_event()`, writes to `normalized_events`. 5. Implement `cert_dataset_loader.py` — bulk-import CERT CSVs into `normalized_events`. | POST to `/ingestion/logs/vpn` → row appears in `normalized_events`. CERT CSVs importable. |
| **M** | 1. Build sequence dataset from CERT v4.2 (sliding window of 10 events per user). 2. Train LSTM autoencoder: `LSTM(128) → LSTM(64) → Dense(32) → Dense(15)`. 3. Compute reconstruction error on training set — save 95th percentile threshold to `lstm_threshold.json`. 4. Save `lstm_model.h5`. | LSTM trained. `lstm_threshold.json` saved. Record AUROC score (target > 0.85). |
| **H** | 1. Provision AWS S3 private bucket (or create a local MinIO container for testing if no AWS access yet). 2. Create `backend/app/services/s3_service.py` — `upload_file()`, `list_files()`, `get_presigned_url()`. 3. Start Electron agent: `electron-agent/main.js` consent screen and `watcher.js` with chokidar on Downloads folder. | S3 (or MinIO) upload/list/presigned_url working. Electron agent detects file drops. |

**End of Day 3 sync:** K demos VPN webhook → normalized_events row. M shares LSTM AUROC. H demos file drop → S3 upload.

---

## Phase 2 — Core ML Pipeline (Days 4–7)
*Goal: M2 baseline running, M3 models serving predictions, M4 risk scores computed*

---

### Day 4 — M2 Behavioral Baseline + M3 Inference Services

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Alembic migration 006: `user_baselines` table with `baseline_dimensions` JSONB. 2. Implement `baseline_service.recompute_baseline(user_id)` — 14-day rolling SQL AVG + STDDEV. 3. Implement `baseline_service.compute_deviation(user_id, event)` returning Signal B using Z-score formula. 4. Implement cold-start detection (< 3 days → down-weight Signal B by 0.5). | Given a user with 14-day history, `compute_deviation()` returns a Signal B float in [0,1]. |
| **M** | 1. Implement `isolation_forest_service.py` as a FastAPI startup singleton — loads `isolation_forest.pkl` + `scaler.pkl`. 2. Implement `predict(feature_vector)` → float [0,1] (normalize using `decision_function()`). 3. Implement `lstm_service.py` as startup singleton — loads `lstm_model.h5` + `lstm_threshold.json`. 4. Implement `predict_sequence(sequence)` → float [0,1] (MSE / threshold, clipped). 5. Mount both services in `backend/app/main.py` startup event. | Both inference services load at startup. `predict()` and `predict_sequence()` return scores in [0,1]. |
| **H** | 1. Alembic migration 007: `incident_cases` table. 2. Implement `incident_service.create_incident()` and `GET /incidents`, `GET /incidents/{id}`, `POST /incidents` endpoints. 3. Implement `PUT /incidents/{id}/status` and `PUT /incidents/{id}/assign`. | Incident CRUD working end-to-end. |

**End of Day 4 sync:** K demos Signal B computation. M demos both models returning scores. H demos incident creation.

---

### Day 5 — M3 Endpoint + M4 Risk Engine Core

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Implement `/api/v1/baseline/{user_id}` (GET) and `/baseline/{user_id}/reset` (POST) endpoints. 2. Schedule `recompute_baseline` as nightly APScheduler job in `scheduler` service. 3. Implement `/api/v1/ingestion/upload` (manual CSV fallback) and `/ingestion/status` health endpoint. | All M2 endpoints working. CERT dataset importable via `/cert-dataset/import`. |
| **M** | 1. Implement `POST /api/v1/anomaly/predict` — the internal pipeline endpoint that calls both models and returns `signal_a = max(IF_score, LSTM_score)`. 2. Alembic migration 008: `anomaly_scores` table (TimescaleDB hypertable). 3. Write the result to `anomaly_scores` table. 4. Implement `GET /anomaly/scores/{user_id}` and `GET /anomaly/scores/{user_id}/timeline`. | Full M3 API working. Send a feature vector to `/anomaly/predict` → score returned + saved to DB. |
| **H** | 1. Alembic migration 009: `alerts` and `alert_channel_log` tables. 2. Implement `alert_dispatcher.py`: `send_email()` using smtplib with HTML template, `send_slack()` using requests.post(). 3. Implement `POST /alerts/dispatch` routing by risk band. | Email and Slack alerts fire on test calls. Dispatch endpoint working. |

**End of Day 5 sync:** M demos the full M3 endpoint. K demos baseline GET + reset. H demos email alert firing.

---

### Day 6 — M4 Risk Formula + Signal C + Risk Bands

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Alembic migration 010: `risk_scores` table (hypertable). 2. Help M wire `baseline_service.compute_deviation()` into `pipeline_worker.py` (Signal B provider). 3. Implement M8 heatmap SQL: `aggregate_by_department()` with GROUP BY + AVG. | Signal B flowing into pipeline. Heatmap SQL query returning department averages. |
| **M** | 1. Implement `risk_engine.compute_context_score(context_indicators)` → Signal C (weighted sum of 5 binary indicators). 2. Implement `risk_engine.fuse_signals(a, b, c, d)` → `raw_score_r` using `R = αA + βB + γC + δD`. 3. Implement `risk_engine.classify_band(raw_score_r)` → "low/medium/high/critical". 4. Implement `POST /api/v1/risk/compute` — receives all 4 signals, writes to `risk_scores`, returns result. | `/risk/compute` with worked example (A=0.92, B=0.85, C=0.70, D=1.0) → R=0.863 verified. |
| **H** | 1. Implement `GET /alerts`, `GET /alerts/{alert_id}`, `POST /alerts/{alert_id}/acknowledge`. 2. Build `alert_escalation_worker.py` — APScheduler every 60s, escalates unacked alerts past 10-min SLA. 3. Implement `POST /incidents/{id}/notes` and `GET /incidents/{id}/export` (basic PDF). | Alert lifecycle complete: dispatch → inbox → acknowledge → escalation. |

**End of Day 6 sync:** M demos risk formula with worked example. K confirms Signal B in pipeline. H demos alert acknowledge flow.

---

### Day 7 — M4.2 Sigmoid + M5 SHAP + Pipeline Wiring

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Implement `PUT /risk/weights` with sum=1.0 validation + audit log. 2. Implement `GET /risk/weights`, `GET /risk/scores/{user_id}`, `/latest`, `/trend`. 3. Implement `PUT /users/{id}/suspend` and `PUT /users/{id}/reinstate` with audit logging. | All M4 endpoints complete. Weight tuning working. Account suspension working. |
| **M** | 1. Implement `sigmoid_transform(r, scale=10, shift=0.5)` in `risk_engine.py` → probability_p. 2. Implement `to_display_score(p)` → 0–100 integer. Verify: `sigmoid(0.863)` ≈ 0.974 → display=97. 3. Implement `shap_explainer.py`: `shap.TreeExplainer(isolation_forest_model)` and `shap.GradientExplainer(lstm_model, background_tensor)`. 4. Implement `explain_isolation_forest()` and `explain_lstm()` both returning top-5 SHAP features. | M4.2 sigmoid working (regression test passes). SHAP explanations return top-5 features with directions. |
| **H** | 1. Wire `alert_dispatcher.dispatch()` to call `incident_service.create_incident()` automatically for risk >= 60. 2. Wire 30-min auto-suspension: after Critical risk score, schedule APScheduler job; if incident unacknowledged at T+30 → call `/users/{id}/suspend`. 3. Write pytest for full M6 dispatch rules. | Auto-incident creation working. Auto-suspension logic wired and tested. |

**End of Day 7 sync:** M demos sigmoid output + SHAP top-5. K demos suspend/reinstate. H demos auto-incident creation.

---

## Phase 3 — Full Pipeline Integration (Days 8–10)
*Goal: One event flows from M1 all the way to audit_log — the full pipeline runs*

---

### Day 8 — SHAP Endpoints + MITRE Mapping + Pipeline Worker

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Implement `pipeline_worker.py` — consumes from RabbitMQ, chains all services in order: `enrich_event_with_tier → compute_deviation → predict → predict_sequence → compute_context_score → fuse_signals → sigmoid → (if score>=0.60) explain → dispatch → write_audit`. 2. Wire `heatmap_service` cache invalidation at end of pipeline. | Full pipeline worker running. One test event flows from queue to audit_log. |
| **M** | 1. Implement `mitre_mapper.py` — static FEATURE_TO_TTP lookup dict (8 mappings). 2. Implement `format_explanation()` with plain-language template substitution. 3. Implement `POST /explain/event` (pipeline-only, called when risk >= 0.60). 4. Implement `GET /explain/{risk_score_id}` and `GET /explain/{risk_score_id}/mitre`. | Full M5 API working. SHAP explanation + MITRE TTPs returned on demand. |
| **H** | 1. Implement Electron `uploader.js` — POST file + metadata to `/storage/backup`. 2. Implement `/storage/backup` backend — stream to S3, write `storage_backup_log` via `write_audit()`. 3. Implement `require_role(['team_lead','manager','hod'])` dependency for storage routes. 4. Implement `/storage/browse` and `/storage/download/{file_id}` (presigned URL). | Full M9 file backup flow: drop file → S3 → audit log. |

**End of Day 8 sync:** Run the integration test: publish one synthetic VPN event → assert rows in normalized_events, anomaly_scores, risk_scores, audit_log all exist within 10s.

---

### Day 9 — NLP Threat Hunt + Analyst Feedback + Full Pipeline Testing

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Implement `/api/v1/heatmap/departments`, `/heatmap/departments/{dept}/trend`, `/heatmap/refresh`. 2. Cache heatmap result in Redis with 60s TTL. 3. Run full pipeline integration test: publish 10 synthetic events (mix of normal + anomalous from CERT dataset) → verify all land in risk_scores with correct bands. | All M8 endpoints working. Pipeline verified with 10 events. |
| **M** | 1. Implement `nlp_service.py` — spaCy `en_core_web_sm` entity extraction (person, date, time, keywords). 2. Implement SQL query builder from extracted entities. 3. Implement `POST /hunt/query` endpoint returning matching normalized_events as timeline. 4. Implement `POST /anomaly/feedback` and `GET /anomaly/feedback/report`. | NL threat hunt returns results for sample queries. Analyst feedback endpoint working. |
| **H** | 1. Write all remaining pytest unit tests for M6, M7, M9 modules. 2. Write pipeline integration test: publish synthetic VPN event → assert rows in all 5 tables. 3. Write M9 test: drop file in temp folder → assert `storage_backup_log` row + S3 object within 5s. | All backend tests passing in CI. Integration test passes. |

**End of Day 9 sync:** Full pipeline demo — simulate Zara's incident scenario end-to-end: VPN login at 2 AM → payroll access → risk score 97 → incident created → email sent.

---

### Day 10 — Postman Collection + API Polish + Bug Fixing

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Create Postman collection in `docs/` with all endpoints documented and example requests for every module. 2. Fix any pipeline bugs found on Day 9. 3. Add `/audit/export` CSV export via `pandas.to_csv()`. | Complete Postman collection. All backend APIs tested manually. |
| **M** | 1. Fix any SHAP or risk scoring bugs from Day 9 pipeline test. 2. Write regression tests in `test_risk.py`: `fuse(0.92,0.85,0.70,1.0)` → 0.863; `sigmoid(0.863)` → ~0.974. 3. Write `test_anomaly.py`: CERT malicious insider scenario → Signal A > 0.80. | All M3/M4/M5 regression tests passing. |
| **H** | 1. Add `GET /audit/export` PDF using ReportLab/WeasyPrint. 2. Fix any incident/alert bugs from Day 9. 3. Final M9 Electron polish — consent screen UX and error handling on upload failure. | PDF audit export working. All Hamza's modules stable and tested. |

---

## Phase 4 — Frontend (Days 11–14)
*Goal: All screens built and wired to live backend*

---

### Day 11 — Auth Page + Executive Dashboard + UBA Page

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Build `frontend/app/(auth)/login/page.tsx` — login form, JWT stored in httpOnly cookie or localStorage. 2. Build `frontend/components/layout/Sidebar.tsx` and `TopNav.tsx` with role-based nav items. 3. Build `frontend/app/dashboard/page.tsx` — Executive Threat Dashboard with risk heatmap overview widget, top-5 at-risk users, MTTD metric. | Login page working. Dashboard shell with real data from `/heatmap/departments`. |
| **M** | 1. Build `frontend/app/users/[userId]/page.tsx` — UBA & Anomaly Detection view: user risk score gauge, anomaly timeline chart (`AnomalyTimeline.tsx`), SHAP waterfall chart (`SHAPWaterfallChart.tsx`), baseline dimensions bar chart. | UBA page showing real anomaly scores + SHAP explanation from backend. |
| **H** | 1. Build `frontend/app/incidents/page.tsx` — incident list with status filters. 2. Build `frontend/app/incidents/[incidentId]/page.tsx` — incident detail: timeline, risk score, SHAP explanation, MITRE TTPs, notes, status update buttons. | Incident list and detail pages working with real backend data. |

---

### Day 12 — Alert Inbox + Asset Registry + Audit Page

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Build `frontend/app/assets/page.tsx` — Asset Registry admin UI: list, add, edit, delete assets with tier selector. 2. Build `frontend/app/heatmap/page.tsx` — `RiskHeatmapGrid.tsx` with Recharts, green/yellow/red, department drill-down trend line, refresh button. | Asset Registry and Heatmap pages fully working. |
| **M** | 1. Build `frontend/app/hunt/page.tsx` — natural language search bar, results as behavioral timeline. 2. Add SHAP waterfall chart with hover tooltips per feature. 3. Add anomaly feedback buttons (True Positive / False Positive) to UBA page → calls `/anomaly/feedback`. | Threat hunt page working. Feedback buttons on UBA page. |
| **H** | 1. Build `frontend/app/alerts/page.tsx` — alert inbox polling every 15s, AlertCard component with risk score badge + SHAP summary + acknowledge button. 2. Build `frontend/app/audit/page.tsx` — read-only immutable log viewer with date/entity filters. 3. Build `frontend/app/storage/page.tsx` — role-gated file vault browser with download buttons. | Alert inbox, audit viewer, and storage pages all working with real data. |

---

### Day 13 — Connectors Settings Page + Role Gating + Frontend Polish

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Build `frontend/app/settings/connectors/page.tsx` — connector health status cards, manual CSV upload UI. 2. Implement `frontend/components/layout/RoleGate.tsx` — hides nav items and pages based on JWT role. 3. Apply `RoleGate` to storage (team_lead/manager/hod), assets (admin), audit (admin/compliance). | Role gating enforced on frontend. Connector settings page working. |
| **M** | 1. Polish UBA page: fix chart responsiveness, add loading skeletons, color-code risk score gauge (green/yellow/orange/red). 2. Polish hunt page: add query history, highlight matched keywords in results. 3. Add weight tuning UI to dashboard settings (admin only) → calls `PUT /risk/weights`. | UBA and hunt pages polished. Weight tuning UI working for admin. |
| **H** | 1. Polish alert inbox: add unread badge count to sidebar, sound notification on new critical alert (optional). 2. Polish incident detail: add evidence export button → calls `/incidents/{id}/export`. 3. Add Electron agent status indicator in dashboard showing whether desktop agent is connected. | All Hamza's frontend pages polished and production-ready. |

---

### Day 14 — End-to-End Frontend/Backend Integration Testing

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Full end-to-end test: start docker-compose, run CERT import, trigger synthetic events, verify all dashboards update. 2. Fix any data-flow bugs between frontend and backend. 3. Ensure `alembic upgrade head` runs cleanly from scratch. | Clean `docker-compose up` → full system working from zero. |
| **M** | 1. Run the full Zara scenario manually through the UI: simulate her event → watch UBA page update in real-time → verify SHAP explanation appears → verify incident created → verify MITRE TTPs shown. 2. Screenshot/record the flow for the demo. | Zara scenario demo recorded and working. |
| **H** | 1. Run full M9 scenario: employee drops file → Electron agent uploads → Bilal browses storage as manager → audit log shows both events. 2. Test alert escalation: create a Critical alert, don't acknowledge, wait 10 min → verify Slack escalation fires. | M9 and M6 escalation scenarios verified. |

**End of Day 14 demo:** Full system demo to the team. Every module shown working with real data.

---

## Phase 5 — Final Polish & Documentation (Day 15)
*Goal: Clean code, complete README, system ready for supervisor demo*

---

### Day 15 — Documentation + Demo Prep + Supervisor Handoff

| Developer | Tasks | Deliverable |
|-----------|-------|-------------|
| **K** | 1. Write `README.md`: how to clone, run `docker-compose up`, run `alembic upgrade head`, seed test data, access the dashboard. 2. Export ERD from database schema. 3. Record a 3-minute system demo video (optional but impressive). | `README.md` complete. Any new developer can run the system in under 10 minutes. |
| **M** | 1. Write `ml/evaluation/M3_precision_recall_report.md` — document IF precision score, LSTM AUROC score, Signal A fusion results vs CERT ground truth. 2. Add comments to `risk_engine.py` and `shap_explainer.py` explaining the math. 3. Ensure all M3/M4/M5 task checklist items in the execution document are ticked. | ML evaluation report written. M3/M4/M5 modules fully documented. |
| **H** | 1. Export Postman collection as JSON to `docs/BTI_API_Collection.postman.json`. 2. Write a 1-page system limitations document covering: 10k EPS limit, cold start, GPU requirement for LSTM. 3. Ensure all M6/M7/M9 task checklist items in execution document are ticked. | Complete API collection. Limitations documented for supervisor. |

---

## 15-Day Summary Timeline

```
Day 1  ████ Foundation: Repo + DB + Auth skeleton + ML EDA
Day 2  ████ Auth/RBAC + Asset Registry + IF Model training
Day 3  ████ M1 Connectors + LSTM training + S3 setup
Day 4  ████ M2 Baseline + M3 Inference services + Incidents
Day 5  ████ M2 Endpoints + M3 API + Alert dispatcher
Day 6  ████ M4 Risk formula + Signal C + Alert lifecycle
Day 7  ████ M4.2 Sigmoid + M5 SHAP + Auto-suspension
Day 8  ████ Full Pipeline Worker + M5 endpoints + M9 complete
Day 9  ████ NL Hunt + Feedback loop + Full pipeline test
Day 10 ████ Postman + Bug fixes + PDF export + Tests
Day 11 ████ Login + Dashboard + UBA page + Incidents frontend
Day 12 ████ Alert inbox + Asset registry + Audit + Storage UI
Day 13 ████ Role gating + Settings + Weight tuning UI + Polish
Day 14 ████ End-to-end integration test + Demo recording
Day 15 ████ README + ML report + API collection + Supervisor prep
```

---

## Dependency Map (Don't Break These)

```
H must finish write_audit() by end of Day 1
  └── K and M need it starting Day 2

K must finish Auth/RBAC by end of Day 2
  └── H and M need require_role() starting Day 3

K must finish normalize_event() by end of Day 3
  └── M needs normalized_events rows to test M3

M must finish M3 inference services by end of Day 4
  └── M4 (Day 6) depends on signal_a being available

M must finish sigmoid by Day 7
  └── K needs display_score to wire into heatmap (Day 8)

H must finish alert_dispatcher by Day 5
  └── K needs to wire it into pipeline_worker (Day 8)
```

---

## Risk Register (What Could Go Wrong)

| Risk | Likelihood | Mitigation |
|------|-----------|------------|
| LSTM training takes too long on CPU | Medium | Start training on Day 1 evening, leave running overnight. Use `epochs=10` for MVP, tune later. |
| CERT v4.2 dataset has missing/unexpected columns | Medium | M checks column availability on Day 1 and flags issues immediately |
| SHAP GradientExplainer fails on LSTM architecture | Low | Fallback to `shap.KernelExplainer` with 50 background samples (slower but reliable) |
| AWS S3 account not available | Low | H uses a local **MinIO** container in docker-compose as a drop-in S3 replacement for development |
| Pipeline worker race conditions | Medium | K uses a single-threaded consumer per queue to avoid concurrency bugs in MVP |
| Frontend takes too long | High | If behind on Day 13, drop hunt/storage UI — backend APIs are more important for the demo |

---

## Definition of MVP Done

By end of Day 15, the following scenario must work **without manual intervention:**

1. Admin imports CERT v4.2 dataset via `/ingestion/cert-dataset/import`
2. Synthetic VPN login event posted to `/ingestion/logs/vpn` for "Zara" (2 AM, new device, payroll access)
3. Pipeline worker processes event through M1 → M1.1 → M2 → M3 → M4 → M4.2 → M5 → M6 → M7
4. Dashboard shows Zara's risk score as **Critical (97)**
5. Email alert dispatched to analyst inbox
6. Incident case created with MITRE TTPs T1078 and T1005
7. Analyst views SHAP explanation on UBA page: "Logged in at 2 AM from new device, downloaded 210 MB of payroll data"
8. Finance department shows **Red** on the heatmap
9. Audit log shows full chain: flagged → alert sent → incident created
10. Manager acknowledges alert — escalation cancelled
