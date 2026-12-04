# BTI Platform - Test Cases

Representative test cases per area. Cases marked **Verified** map to the 7 backend files and 2
agent files with documented, reproducible pass results (see [TEST_STRATEGY.md](TEST_STRATEGY.md)).
Cases marked **Needs verification** are illustrative - they describe what the named test file
*should* be checking based on the feature it targets, not a confirmed assertion inside it. Treat
them as a checklist for whoever audits Bug B6, not as a report of existing coverage.

---

## 1. Verified Areas

### 1.1 Agent token hashing (`test_token_hashing.py`) - Verified

| ID | Case | Expected result |
|----|------|------------------|
| TC-TH-01 | Generate a plaintext agent token, hash with `DB_HMAC_SECRET`, store digest | Stored value is the HMAC-SHA256 digest, not the plaintext |
| TC-TH-02 | Validate an incoming token against a stored digest using the same secret | Validation succeeds |
| TC-TH-03 | Validate an incoming token against a stored digest using a different secret | Validation fails |

### 1.2 Event idempotency (`test_event_idempotency.py`) - Verified

| ID | Case | Expected result |
|----|------|------------------|
| TC-EI-01 | Submit the same `event_id` twice via `POST /ingestion/events` | Second call returns the existing event record, no duplicate row created |
| TC-EI-02 | Submit two events with different `event_id` values | Both are persisted as distinct rows |

### 1.3 Outbox publish + retry (`test_publish_outbox.py`, `test_phase4b_outbox.py`) - Verified

| ID | Case | Expected result |
|----|------|------------------|
| TC-OB-01 | Persist event to `raw_events_outbox` with status `pending` when RabbitMQ publish fails | Row remains `pending`, no exception propagates to the caller |
| TC-OB-02 | Scheduler retries pending outbox rows | Row transitions to `published` once RabbitMQ is reachable |
| TC-OB-03 | EPR consumer acknowledges message only on successful processing | NACK/requeue on processing failure (per `test_epr_consumer.py`) |

### 1.4 Auth lockout (`test_auth_lockdown.py`) - Verified

| ID | Case | Expected result |
|----|------|------------------|
| TC-AL-01 | 5 consecutive failed login attempts for one user | Account locked for 15 minutes (per `CHANGELOG.md` §4) |
| TC-AL-02 | Login attempt during lockout window | Rejected regardless of password correctness |
| TC-AL-03 | Login attempt after lockout window expires | Normal login flow resumes |

### 1.5 Phase 4A fixes (`test_phase4a_fixes.py`) - Verified passing, scope not independently confirmed

| ID | Case | Expected result |
|----|------|------------------|
| TC-P4A-01 | [Needs verification] - file passes but its exact assertions were not read in this pass; re-derive case list by reading the file before relying on it for account-lifecycle coverage claims | - |

---

## 2. Needs Verification

### 2.1 Anomaly detection (`test_anomaly.py`, `test_xgboost.py`, `test_ml_inference.py`, `test_anomaly_benchmark.py`)

| ID | Case | Expected result (illustrative) |
|----|------|----------------------------------|
| TC-AN-01 | Feed a known-normal 13-feature vector through `xgboost_service.py` | `P(threat)` score is low (< 0.3) |
| TC-AN-02 | Feed a known-anomalous feature vector (high after-hours/exe counts) | `P(threat)` score is elevated |
| TC-AN-03 | LSTM inference with fewer than 10 days of history | Pipeline falls back to XGBoost-only signal (`A = xgb_score`), per `ARCHITECTURE.md` §4 |
| TC-AN-04 | LSTM inference with ≥10 days of history | Fusion applies `A = 0.9×lstm_score + 0.1×xgb_score` |
| TC-AN-05 (benchmark) | Run inference across a batch and measure latency/throughput | No documented target exists yet - see [PERFORMANCE_TESTING.md](PERFORMANCE_TESTING.md) |

### 2.2 Risk engine (`test_risk.py`, `test_risk_regression.py`, `test_risk_day7.py`)

| ID | Case | Expected result (illustrative) |
|----|------|----------------------------------|
| TC-RK-01 | Compute `R_raw = 0.40A + 0.35B + 0.15C + 0.10D` for known signal inputs | Matches hand-calculated value |
| TC-RK-02 | Apply sigmoid transform to `R_raw` | Result in `[0, 1]`, band assigned per thresholds (LOW <0.30, MEDIUM 0.30–0.60, HIGH 0.60–0.85, CRITICAL >0.85) |
| TC-RK-03 | `is_synthetic: true` fallback case | ⚠️ Known bug B5 - this fallback silently returns fabricated data; a correct test would assert the UI/caller is warned, which the current implementation does not do |
| TC-RK-04 (regression) | Re-run a previously-computed risk score against current code | Score unchanged within tolerance - guards against unintentional formula drift |

### 2.3 SHAP explanations (`test_explain.py`)

| ID | Case | Expected result (illustrative) |
|----|------|----------------------------------|
| TC-EX-01 | Generate SHAP values for a known anomaly-flagged event | Top-5 contributing features returned, ranked by magnitude |
| TC-EX-02 | Generate explanation for an event with no stored anomaly score | Graceful error/empty response, not a crash |

### 2.4 Incidents (`test_incidents.py`)

| ID | Case | Expected result (illustrative) |
|----|------|----------------------------------|
| TC-INC-01 | Auto-create incident case on CRITICAL risk band | `IncidentCase` row created, `severity` set, MITRE TTPs attached |
| TC-INC-02 | PDF export | ⚠️ Known bug B1 - `ImportError` on `_synthetic_fallback`; any test claiming this passes should be treated with suspicion until the import is independently checked |

### 2.5 Alerts (`test_alerts.py`)

| ID | Case | Expected result (illustrative) |
|----|------|----------------------------------|
| TC-AL2-01 | Dispatch alert on HIGH/CRITICAL risk band | Email + Slack dispatch attempted, logged to `AlertChannelLog` |
| TC-AL2-02 | Acknowledge an alert | SLA escalation timer stops |
| TC-AL2-03 | Leave a CRITICAL alert unacknowledged past the SLA window | Escalation/auto-suspend path triggers (exact window: 30 min per `CLAUDE.md` §5, or 10 min alert + 30 min suspend per the two-phase model in `CHANGELOG.md` §7 - these two sources should be reconciled before writing the real test) |

### 2.6 Audit (`test_audit.py`)

| ID | Case | Expected result (illustrative) |
|----|------|----------------------------------|
| TC-AU-01 | Attempt to UPDATE or DELETE an audit log row | Not possible via any application code path (insert-only by design) |
| TC-AU-02 | Any pipeline decision (risk score, alert dispatch, incident creation) | Produces a corresponding audit log entry |

### 2.7 Named scenario tests (`test_day10.py`, `test_day12.py`, `test_day13.py`, `test_zara_scenario.py`)

| ID | Case | Expected result |
|----|------|------------------|
| TC-SC-01 | [Needs verification] - these names don't map to a documented module or feature; read each file directly to determine what scenario it actually encodes before including it in any coverage claim | - |

---

## 3. Electron Agent - Verified

### 3.1 Upload retry (`b7-uploader-retry-test.js`) - 20/20

| ID | Case | Expected result |
|----|------|------------------|
| TC-UP-01 | Upload fails, backend unreachable | Retries with exponential backoff (1s, 2s, 4s, per `DEMO_GUIDE.md`) |
| TC-UP-02 | Retries exhausted | `outcome = 'completed_no_backup'`, no data loss, persisted to `bti-queue.jsonl` |

### 3.2 Backup failure (`ti17-backup-failure-test.js`) - 11/11

| ID | Case | Expected result |
|----|------|------------------|
| TC-BK-01 | MinIO/backend backup call fails mid-upload | Failure handled without crashing the agent process |

---

## 4. Electron Agent - Needs Verification

| ID | File | Case (illustrative) |
|----|------|----------------------|
| TC-USB-01 | `usb-monitor-test.js` | USB device insertion/removal detected and reported as `device_events` |
| TC-VPN-01 | `vpn-extension-test.js` | VPN browser extension presence/activity detected |
| TC-CHK-01 | `ti03-chokidar-ignore-test.js` | Ignored paths (e.g. temp files) are not reported as `file_ops_count` |
| TC-SCN-01 | `ti10-scanner-fallback-test.js` | File scanner falls back gracefully when VirusTotal API key is absent (per `DEMO_GUIDE.md` known limitations) |
| TC-NET-01 | `ti13-ti15-network-failure-test.js` | Agent survives extended network outage without data loss |
| TC-SHT-01 | `ti18-shutdown-recovery-test.js`, `ti18-scenario-b-child.js` | Agent recovers queued work correctly after an abrupt process shutdown/restart |

---

*Last updated: 2026-12-03*
