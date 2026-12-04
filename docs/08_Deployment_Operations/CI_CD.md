# BTI Platform - CI/CD

## Current State: No CI/CD Pipeline Exists

**This is a documented gap, not an oversight to paper over.** Nothing in this repository evidences an automated pipeline - there is no `.github/workflows/` directory, no `Jenkinsfile`, no `.gitlab-ci.yml`, and no other CI configuration observed. All testing, building, and deployment described elsewhere in these docs (`SETUP.md`, `DEMO_GUIDE.md`) is run manually by a developer on their own machine.

Consequences of this gap:

- There is no automatic check that a change doesn't break the 7 confirmed-passing backend test files before it merges.
- There is no automated build verification for the frontend or the Electron agent.
- Manual testing (see `SETUP.md` section 9) is the only verification step currently exercised, and it depends on the developer remembering to run it.

This gap should be closed before the platform is used beyond the FYP demo context.

---

## Proposed CI Pipeline (Not Yet Implemented)

The following is a **recommendation only** - nothing below exists in the repository today. It is scoped to what's already verified to work, so it would not require new infrastructure beyond a standard GitHub Actions runner.

### Stage 1 - Backend

```yaml
# .github/workflows/backend.yml (proposed)
- Install Python 3.11, pip install -r backend/requirements.txt
- Run isolated tests (no DB/infra required):
  cd backend && PYTHONPATH=. pytest tests/test_token_hashing.py tests/test_epr_consumer.py \
    tests/test_phase4b_outbox.py tests/test_publish_outbox.py tests/test_phase4a_fixes.py \
    tests/test_auth_lockdown.py tests/test_event_idempotency.py -q
  # Expected per SETUP.md: 182 passed, 9 skipped
```

The remaining backend test files (`test_anomaly.py`, `test_risk.py`, `test_incidents.py`, `test_alerts.py`, `test_audit.py`, `test_baseline.py`, `test_ingestion.py`, `test_explain.py`, `test_xgboost.py`, `test_ml_inference.py`, `test_anomaly_benchmark.py`, `test_risk_regression.py`, `test_risk_day7.py`, `test_day10.py`, `test_day12.py`, `test_day13.py`, `test_zara_scenario.py`, `test_electron_agent.py`) were flagged in `docs/KNOWN_ISSUES.md` (Bug B6) as unverified - their content needs inspection before they can be trusted in a gating pipeline. Running them in CI today risks either false confidence (if they're stubs) or spurious failures (if they need live infra this stage doesn't provide).

### Stage 2 - Electron Agent

```yaml
# proposed
- Install Node 20
- cd electron-agent && npm install
- node tests/b7-uploader-retry-test.js      # expect 20/20
- node tests/ti17-backup-failure-test.js    # expect 11/11
```

The remaining `electron-agent/tests/*.js` scripts (perf-p0, perf-p03*, perf-p05/06, phase1-config01, ti03/ti10/ti13/ti15/ti18, usb-monitor-test, vpn-extension-test) should be triaged and added once each is confirmed stable enough to gate on.

### Stage 3 - Frontend

```yaml
# proposed
- Install Node 20
- cd frontend && npm install && npm run build
- (optional, requires a running backend - not suitable for a pure CI job as-is):
  npx playwright install chromium && npm run test:e2e
```

The Playwright e2e suite requires a live backend and frontend, which makes it a poor fit for a simple build-time CI job without a docker-compose-in-CI step. A reasonable next step would be running `docker compose up -d` inside the CI job before the Playwright stage, with a health-check wait on the backend startup log line.

### Stage 4 - Lint (proposed, not currently configured)

No linter configuration for the backend (flake8/ruff) was found during review of the doc set compiled so far. The frontend has `eslint.config.js`, so `npm run lint` (if defined in `frontend/package.json`) is a reasonable first CI gate to add immediately, before the test stages above.

### What this pipeline does not cover

- No automated deployment step - deployment remains the manual `docker compose up --build` process in `DEPLOYMENT_GUIDE.md`.
- No ML model retraining/validation gate - the three ML artifacts (XGBoost, LSTM, Isolation Forest) are trained offline and loaded as static files; CI does not retrain or revalidate them.
- No security scanning (dependency audit, container scanning) - also a gap worth raising separately with the project owner.

---

*Last updated: 2026-12-03*
