# BTI Platform - Test Strategy

## 1. Purpose

This document defines the overall testing approach for the BTI Platform across its three
codebases: the FastAPI backend, the Electron desktop agent, and the React frontend. It also
states plainly what is **verified** (actually run and confirmed passing) versus what is
**present but unverified** (a test file exists in the repository but its content, correctness,
and pass/fail status have not been confirmed in this documentation pass).

This distinction matters. `docs/KNOWN_ISSUES.md` already tracks this gap as **Bug B6 - Test
File Content [UNVERIFIED]**. This strategy document does not resolve B6; it describes the
testing landscape honestly so the gap stays visible instead of being papered over.

---

## 2. Testing Layers by Codebase

| Codebase | Framework | Location | Status |
|----------|-----------|----------|--------|
| Backend (Python/FastAPI) | pytest | `backend/tests/` (26 files) | ⚠️ Partially verified - 7 files confirmed passing, 19 unverified |
| Electron Agent (Node.js) | Custom script-style tests (no framework - plain `.js` scripts with assertions) | `electron-agent/tests/` (16 files) | ⚠️ Partially verified - 2 files confirmed passing with exact counts, 14 unverified |
| Frontend (React) | Playwright (e2e) | `frontend/tests/e2e/` | ❓ Unverified - setup documented, no confirmed run recorded |

---

## 3. What Is Actually Verified

Per `SETUP.md`, exactly **7 backend test files** have a documented, reproducible pass result:

```
test_token_hashing.py
test_epr_consumer.py
test_phase4b_outbox.py
test_publish_outbox.py
test_phase4a_fixes.py
test_auth_lockdown.py
test_event_idempotency.py
```

Running these together (`pytest tests/test_token_hashing.py tests/test_epr_consumer.py
tests/test_phase4b_outbox.py tests/test_publish_outbox.py tests/test_phase4a_fixes.py
tests/test_auth_lockdown.py tests/test_event_idempotency.py -q`) is documented to produce:

```
182 passed, 9 skipped
```

with **no database required** - these are isolated unit/logic tests. See
[UNIT_TESTING.md](UNIT_TESTING.md) for the exact command and prerequisites.

Two Electron Agent test scripts have documented exact pass counts:

| File | Result |
|------|--------|
| `b7-uploader-retry-test.js` | 20/20 |
| `ti17-backup-failure-test.js` | 11/11 |

No other test file in this project - backend or agent - has a documented, reproducible pass
count in the project's own documentation as of 2026-12-03.

---

## 4. What Is Unverified (the honest gap)

### Backend - 19 files, content/depth unconfirmed (Bug B6)

```
test_alerts.py            test_anomaly.py           test_anomaly_benchmark.py
test_audit.py              test_baseline.py          test_day10.py
test_day12.py               test_day13.py             test_electron_agent.py
test_explain.py             test_incidents.py         test_ingestion.py
test_ml_inference.py        test_risk.py              test_risk_day7.py
test_risk_regression.py     test_xgboost.py           test_zara_scenario.py
```

The 2026-11-16 audit (`docs/KNOWN_ISSUES.md`, Bug B6) notes that an **earlier** audit pass
reported these files as empty/placeholder, but a later directory listing showed file names
that strongly suggest real test content (e.g. `test_zara_scenario.py`, `test_risk_regression.py`).
Neither claim has been confirmed by actually reading file contents and executing them. Until
someone does that work, this list should be treated as **unknown quality**, not as either
"broken" or "working."

### Electron Agent - 14 files, not yet run/confirmed

```
perf-p0-test.js            perf-p03-test.js           perf-p03c-e2e-test.js
perf-p03c-queue-test.js    perf-p05-identity-auth-test.js
perf-p06-auth-e2e-test.js  phase1-config01-test.js    ti03-chokidar-ignore-test.js
ti10-scanner-fallback-test.js  ti13-ti15-network-failure-test.js
ti18-scenario-b-child.js   ti18-shutdown-recovery-test.js
usb-monitor-test.js        vpn-extension-test.js
```

These files exist and their names describe plausible, specific coverage areas (USB monitoring,
VPN extension detection, network failure handling, auth e2e, performance). None has a
documented run result in this project's existing docs.

### Frontend - entirely unverified

`frontend/tests/e2e/` exists and `SETUP.md` documents the setup steps (`npx playwright install
chromium`, then `npm run test:e2e`), but no run has been recorded with a pass/fail count.

---

## 5. Guiding Principles for This Test Suite

1. **Never upgrade a file from "unverified" to "passing" without actually running it.** This
   document's value depends on the distinction being trustworthy.
2. **Backend logic tests do not require infrastructure.** The 7 confirmed files run without a
   database, which is why they're the safest starting point for anyone auditing test health.
3. **Electron Agent tests are plain assertion scripts, not a test runner framework.** Each is
   invoked directly with `node tests/<file>.js` and prints its own pass/fail summary - there is
   no single command that runs "all" agent tests at once in documented form.
4. **Frontend e2e tests require a live stack.** Both backend and frontend must be running
   before Playwright tests are meaningful - this is unlike the isolated backend unit tests.
5. **Closing Bug B6 is the single highest-leverage testing task on this project.** 19 backend
   files of unknown quality is a bigger documentation risk than any individual missing test.

---

## 6. Related Documents

- [TEST_PLAN.md](TEST_PLAN.md) - per-module test coverage mapping and gaps
- [TEST_CASES.md](TEST_CASES.md) - concrete test case tables
- [TEST_SCENARIOS.md](TEST_SCENARIOS.md) - end-to-end manual/e2e scenarios
- [UNIT_TESTING.md](UNIT_TESTING.md) - backend pytest execution guide
- [INTEGRATION_TESTING.md](INTEGRATION_TESTING.md) - agent + frontend e2e execution guide
- [PERFORMANCE_TESTING.md](PERFORMANCE_TESTING.md) - existing perf scaffolding and gaps
- `docs/KNOWN_ISSUES.md` - Bug B6 tracking entry

---

*Last updated: 2026-12-03*
