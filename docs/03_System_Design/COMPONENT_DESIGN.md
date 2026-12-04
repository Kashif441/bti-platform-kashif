# BTI Platform - Component Design

Component-level breakdown of the backend services, frontend structure, and Electron
agent modules. For the system-wide picture, see `SYSTEM_ARCHITECTURE.md`; for exact
API routes per component, see `docs/04_API_Documentation/API_ENDPOINTS.md` and
`../API_DOCUMENTATION.md`.

---

## 1. Backend Services (`backend/app/services/`)

| Component | Responsibility | Key dependency |
|-----------|-----------------|-----------------|
| `ingestion_service.py` | Validate and normalize incoming agent/connector events; write to `raw_events` + transactional outbox | PostgreSQL, agent token validation |
| `baseline_service.py` | Compute/store 14-day rolling mean/std per user per CERT feature; serve Signal B deviation | `user_baselines` table |
| `xgboost_service.py` | Load `xgb_model.pkl`/`xgb_scaler.pkl` at startup; score events (supervised, tabular) | ML artifacts, singleton loaded in `main.py` lifespan |
| `lstm_service.py` | Load `lstm_model.keras`/`lstm_scaler.pkl`/`lstm_threshold.json`; score 10-day sequences (temporal) | Requires ≥10 days of per-user history |
| `isolation_forest_service.py` | Load `isolation_forest_retrained.pkl`/`if_scaler_retrained.pkl`; unsupervised supplemental scoring | Feeds analyst feedback / precision-recall reporting |
| `risk_engine.py` | Fuse Signals A–D into `R`, apply sigmoid calibration, classify risk band, hold tunable weights | Baseline, anomaly, context, asset services |
| `shap_explainer.py` | Build `TreeExplainer`/`GradientExplainer`, produce top-feature SHAP values per event | Model artifacts; feeds `event_explanations` |
| `mitre_mapper.py` | Map top contributing features to MITRE ATT&CK Enterprise technique IDs | SHAP output |
| `alert_dispatcher.py` | Dispatch alerts via SMTP + Slack webhook when risk is HIGH/CRITICAL; log per-channel delivery status | `alert_channel_logs`, `email_service.py` |
| `incident_service.py` | Auto-create SOC incident cases on CRITICAL risk; manage case status lifecycle | `incident_cases` table |
| `audit_service.py` | Write insert-only audit records for every pipeline decision and analyst action | `audit_logs` table (no UPDATE/DELETE path) |
| `totp_service.py` | Generate/verify TOTP secrets and codes (Google Authenticator-compatible) via `pyotp` | Redis (vault session TTL) |
| `email_service.py` | Centralized SMTP sender for every outbound notification type (invite, approval, suspension alert, heartbeat alert, etc.) | No-op if `SMTP_USER`/`SMTP_PASSWORD` unset |
| `heartbeat_monitor.py` | Two-stage check on agent heartbeat staleness (30 min grace alert, 60 min forced logout) | Redis flags to avoid duplicate alerts, JWT blacklist |
| `auto_suspension_worker.py` | Two-phase sustained-risk handling (10 min IT Head alert, 30 min auto-suspend) | `alert_escalation_worker.py` scheduler loop |
| `retrain_service.py` | Model retraining trigger/orchestration | Status/implementation depth not fully verified - see `docs/KNOWN_ISSUES.md` B6 and `DEVELOPMENT_STATUS.md` |

---

## 2. Frontend Structure (`frontend/src/`)

```
main.jsx → App.jsx (root router, role-gated route table)
              │
              ├── api/client.js
              │     Axios instance, baseURL from VITE_API_URL
              │     Request interceptor  → attaches Authorization: Bearer <JWT>
              │     Response interceptor → 401 → redirect to /login
              │
              └── pages/  (20+ components, one per route - see UI_UX_DESIGN.md for the
                           full inventory and minimum role per page)
                    ├── manage/            (UserManagement.jsx and other admin-only views)
                    └── components/
                          ├── layout/Sidebar.jsx     (role-filtered nav)
                          └── charts e.g. SHAPWaterfallChart.jsx, SHAPChart.jsx
```

The frontend's route guards are a UX convenience - they hide/redirect pages for a role
that shouldn't see them - but every backend endpoint independently enforces the same
role check with `require_roles()`, so a direct API call bypassing the UI still gets a
403 (`DEMO_GUIDE.md` Step 10 demonstrates this explicitly).

---

## 3. Electron Agent Modules (`electron-agent/`)

| Module | Responsibility |
|--------|-----------------|
| `main.js` | Electron main process; system tray (minimize-to-tray instead of quit); orchestrates all monitors |
| `watcher.js` | Chokidar-based filesystem watcher (Downloads/, Desktop/, Documents/) feeding `file_ops_count`, `exe_file_count` |
| `usb-monitor.js` | WMI `Win32_LogicalDisk` polling (every ~3s) for USB device insertion/removal → `device_events` |
| `feature-collector.js` | Aggregates Windows Event Log data (via PowerShell) and other signals into the 13 CERT features |
| `browser-history.js` / `vpn-monitor.js` / `vpn-extension-scanner.js` | HTTP/VPN activity monitoring → `http_count`, `unique_urls` |
| `file-scanner.js` | Per-file scan pipeline on new file events: extension risk check → content inspection → optional VirusTotal check → feature collection |
| `scan-queue.js` | Persistent on-disk queue (`bti-queue.jsonl`) so scan/upload jobs survive process restarts |
| `uploader.js` | HTTP upload to backend with HMAC agent-token auth; retries failed uploads up to 4 times with exponential backoff (1s/2s/4s/8s) |
| `auth-headers.js` | Builds the HMAC-authenticated request headers for every outbound call |
| `companion-extension/`, `native-host/` | Browser-extension-side and native-messaging-host-side support for browser activity monitoring |
| `consent.html` | User-facing consent screen shown before monitoring starts |

---

*Last updated: 2026-12-03*
