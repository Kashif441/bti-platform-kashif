# BTI Platform - Integration Testing Guide

Covers the Electron Agent's JS test scripts and the frontend's Playwright e2e setup. Unlike the
backend unit tests in [UNIT_TESTING.md](UNIT_TESTING.md), these generally require more of the
real stack to be running or exercise real filesystem/network behavior.

---

## 1. Electron Agent Tests

These are plain Node.js scripts under `electron-agent/tests/` - there is no shared test runner
framework (no Jest/Mocha config found); each script is invoked directly and prints its own
result.

### 1.1 Confirmed-passing scripts

```bash
cd electron-agent
node tests/b7-uploader-retry-test.js    # documented result: 20/20
node tests/ti17-backup-failure-test.js  # documented result: 11/11
```

**What they cover:**
- `b7-uploader-retry-test.js` - upload retry with exponential backoff when the backend is
  unreachable; persistence to the local queue (`bti-queue.jsonl`) on exhaustion.
- `ti17-backup-failure-test.js` - graceful handling when a backup/upload call fails mid-flight.

### 1.2 Remaining scripts (run individually, results not yet recorded)

```bash
cd electron-agent
node tests/usb-monitor-test.js
node tests/vpn-extension-test.js
node tests/ti03-chokidar-ignore-test.js
node tests/ti10-scanner-fallback-test.js
node tests/ti13-ti15-network-failure-test.js
node tests/ti18-shutdown-recovery-test.js
node tests/ti18-scenario-b-child.js
node tests/phase1-config01-test.js
node tests/perf-p0-test.js
node tests/perf-p03-test.js
node tests/perf-p03c-e2e-test.js
node tests/perf-p03c-queue-test.js
node tests/perf-p05-identity-auth-test.js
node tests/perf-p06-auth-e2e-test.js
```

Note the naming pattern: `ti*` scripts appear to be numbered technical-issue/integration test
cases, `perf-p0*` scripts appear to be performance/pipeline-phase tests (see
[PERFORMANCE_TESTING.md](PERFORMANCE_TESTING.md)), and `ti18-scenario-b-child.js` is likely a
child process spawned by `ti18-shutdown-recovery-test.js` rather than a standalone test - check
the parent file before running the child in isolation, since it may expect to be invoked as a
subprocess, not run directly.

### 1.3 Prerequisites

- `cd electron-agent && npm install` before running any test.
- Several of these scripts likely exercise real filesystem watching (chokidar) or real network
  calls - check each script's header before running it against a shared/live backend, since a
  network-failure test in particular may intentionally sever connectivity assumptions.

---

## 2. Frontend E2E (Playwright)

### 2.1 Setup

```bash
cd frontend
npx playwright install chromium   # once, installs the browser binary
```

### 2.2 Running

**Prerequisite: both backend and frontend must already be running** (`docker compose up
--build`, or `npm run dev` for the frontend in dev mode). The e2e suite drives a real browser
against the real stack - it is not a mocked/isolated test.

```bash
cd frontend
npm run test:e2e
```

### 2.3 Status

`frontend/tests/e2e/` exists and `playwright.config.js` is present at the frontend root, but no
run of this suite has a documented pass/fail count in this project's existing docs. Run it once
against a freshly seeded stack (demo accounts auto-seed on first backend start - see
`SETUP.md` §5) and record the result here.

Suggested first run to validate the harness itself works, before trusting its results:

```bash
cd frontend
npm run test:e2e -- --reporter=list
```

---

## 3. What "Integration" Means Differently in Each Layer

| Layer | What's actually integrated |
|-------|------------------------------|
| Electron Agent tests | Real filesystem (chokidar), real child processes, sometimes real network calls - but not necessarily a real backend |
| Frontend e2e | Real browser (Chromium) driving the real React app against a real running backend + database |
| Backend confirmed unit tests | Deliberately **not** integrated - no DB, no RabbitMQ, no Docker (see [UNIT_TESTING.md](UNIT_TESTING.md)) |

There is currently no documented backend integration test that exercises the full pipeline
(ingestion → RabbitMQ → worker → ML inference → risk engine → alert dispatch → audit) end to end
in an automated way. The closest thing to that coverage today is the manual walkthrough in
[TEST_SCENARIOS.md](TEST_SCENARIOS.md) §4, which is run by hand via the demo guide, not by CI.

---

*Last updated: 2026-12-03*
