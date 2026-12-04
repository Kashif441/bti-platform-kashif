# BTI Platform - Test Plan

## 1. Scope

Maps each functional module (M1–M9, authentication/account lifecycle, and the ML/risk
pipeline) to the test file(s) that nominally cover it, and flags where no test file appears to
exist at all. See [TEST_STRATEGY.md](TEST_STRATEGY.md) for the verified-vs-unverified
distinction referenced throughout this plan (✅ = confirmed passing, ❓ = file exists, content
unverified, ❌ = no test file found).

---

## 2. Module Coverage Map

| Module | Feature | Mapped test file(s) | Coverage status |
|--------|---------|----------------------|------------------|
| M1 | Ingestion (events, outbox, idempotency) | `test_ingestion.py`, `test_event_idempotency.py`, `test_publish_outbox.py`, `test_phase4b_outbox.py` | ✅ for the 3 outbox/idempotency files; ❓ for `test_ingestion.py` |
| M1 | EPR consumer (RabbitMQ consumption path) | `test_epr_consumer.py` | ✅ |
| M2 | Baseline (14-day rolling stats) | `test_baseline.py` | ❓ |
| M3 | Anomaly detection (XGBoost, LSTM, IF) | `test_anomaly.py`, `test_xgboost.py`, `test_ml_inference.py`, `test_anomaly_benchmark.py` | ❓ (all four) |
| M4 | Risk engine (4-signal fusion) | `test_risk.py`, `test_risk_regression.py`, `test_risk_day7.py` | ❓ (all three) |
| M5 | SHAP explanations | `test_explain.py` | ❓ |
| M5.1 | NLP threat hunting | - | ❌ No test file found for `hunt.py` / `nlp_service.py` |
| M6 | Alerts + dispatch + escalation | `test_alerts.py` | ❓ |
| M7 | Audit trail (immutability) | `test_audit.py` | ❓ |
| M8 | Departmental heatmap | - | ❌ No test file found for `heatmap.py` |
| M9 | Storage / file evidence vault | - | ❌ No test file found for `storage.py` (electron-agent-side upload covered separately - see below) |
| Incidents | SOC case management + PDF export | `test_incidents.py` | ❓ (note: PDF export is independently known-broken, Bug B1 - a passing test here would itself be suspicious and should be double-checked) |
| Auth | JWT auth, lockout | `test_auth_lockdown.py` | ✅ |
| Auth | Agent token hashing (HMAC) | `test_token_hashing.py` | ✅ |
| Auth | TOTP/MFA | - | ❌ No dedicated test file found for `totp_service.py` |
| Account lifecycle | Invite → set-password → approval → suspension/reactivation | `test_phase4a_fixes.py` (partial - unclear exact scope without reading) | ⚠️ `test_phase4a_fixes.py` confirmed passing but its functional scope is inferred from the name, not verified against the account-lifecycle feature set described in `CHANGELOG.md` §3 |
| Reports | PDF/CSV report generation (`reports.py`) | - | ❌ No test file found |
| Retrain | Model retraining (`retrain.py`) | - | ❌ No test file found |
| Connectors | Slack/Jira/GDrive/VPN/Gmail/GitLab | - | ❌ No test file found in `backend/tests/`; connector-adjacent coverage exists only on the agent side (`vpn-extension-test.js`) |
| Assets | Crown Jewel asset registry | - | ❌ No test file found |
| Electron Agent | Core agent behavior (generic) | `test_electron_agent.py` (backend-side) | ❓ - unclear if this tests the agent itself or the backend's `/agent` endpoint |
| Scenario / regression | Named scenario tests | `test_day10.py`, `test_day12.py`, `test_day13.py`, `test_zara_scenario.py` | ❓ (all four) - names suggest sprint-day regression snapshots or a named demo scenario; actual assertions unconfirmed |

---

## 3. Electron Agent Module Coverage

| Feature | Mapped test file(s) | Coverage status |
|---------|----------------------|------------------|
| Upload retry with backoff | `b7-uploader-retry-test.js` | ✅ 20/20 |
| Backup failure handling | `ti17-backup-failure-test.js` | ✅ 11/11 |
| USB device monitoring | `usb-monitor-test.js` | ❓ |
| VPN extension / connector detection | `vpn-extension-test.js` | ❓ |
| Chokidar file-watcher ignore rules | `ti03-chokidar-ignore-test.js` | ❓ |
| File scanner fallback behavior | `ti10-scanner-fallback-test.js` | ❓ |
| Network failure resilience | `ti13-ti15-network-failure-test.js` | ❓ |
| Shutdown / recovery | `ti18-shutdown-recovery-test.js`, `ti18-scenario-b-child.js` | ❓ |
| Config loading (phase 1) | `phase1-config01-test.js` | ❓ |
| Identity/auth e2e | `perf-p05-identity-auth-test.js`, `perf-p06-auth-e2e-test.js` | ❓ |
| Delivery pipeline / outbox performance | `perf-p0-test.js`, `perf-p03-test.js`, `perf-p03c-e2e-test.js`, `perf-p03c-queue-test.js` | ❓ - see [PERFORMANCE_TESTING.md](PERFORMANCE_TESTING.md) |

---

## 4. Gaps Summary (Priority Order)

| Priority | Gap | Why it matters |
|----------|-----|-----------------|
| High | No test coverage found for TOTP/MFA (`totp_service.py`) | This is a core security control (vault access gating, login MFA) with zero confirmed or even plausible test coverage |
| High | 19 backend test files of unknown validity (Bug B6) | Blocks any confident claim about M3/M4/M5/M6/M7/Incidents coverage |
| Medium | No test coverage for Reports, Retrain, Connectors, Assets, Heatmap, Storage | These are complete, shipped features (per `DEVELOPMENT_STATUS.md`) with no corresponding backend test file |
| Medium | No test coverage for NLP Hunt (M5.1) | A fully implemented analyst-facing feature with no test file |
| Low | Frontend e2e suite never confirmed run | Setup is documented but no pass/fail record exists |

---

## 5. Recommended Next Actions

1. Read and run the 19 unverified backend files individually; record pass/fail/skip counts per
   file in [UNIT_TESTING.md](UNIT_TESTING.md) and close Bug B6 once done.
2. Add test coverage for TOTP/MFA, Reports, Retrain, Connectors, Assets, and Heatmap - in that
   order, starting with TOTP/MFA since it is the security-critical gap.
3. Run the Playwright e2e suite once and record the result in [INTEGRATION_TESTING.md](INTEGRATION_TESTING.md).

---

*Last updated: 2026-12-03*
