# BTI Platform - Unit Testing Guide (Backend)

## 1. The Confirmed-Passing Subset

The only backend test run with a documented, reproducible result is this exact command (from
`SETUP.md` and `DEMO_GUIDE.md`):

```bash
cd backend
# Activate virtualenv first
export PYTHONPATH=.
pytest tests/test_token_hashing.py tests/test_epr_consumer.py tests/test_phase4b_outbox.py \
       tests/test_publish_outbox.py tests/test_phase4a_fixes.py tests/test_auth_lockdown.py \
       tests/test_event_idempotency.py -q
```

**Expected output:** `182 passed, 9 skipped`

**Properties of this subset:**
- Runs with **no database connection required** - these are isolated unit/logic tests, not
  integration tests against a live Postgres instance.
- Does not require Docker to be running.
- Any failure here indicates either missing Python dependencies (check `requirements.txt`) or
  an actual regression - not missing infrastructure.
- The 9 skips are expected and not a failure signal on their own; if the skip count changes,
  investigate why before assuming it's benign.

**What each file covers (by name and confirmed role):**

| File | Area |
|------|------|
| `test_token_hashing.py` | HMAC-SHA256 agent token hashing/validation (`DB_HMAC_SECRET`) |
| `test_epr_consumer.py` | RabbitMQ consumer ACK/NACK + idempotent processing |
| `test_phase4b_outbox.py` | Transactional outbox, phase 4B logic |
| `test_publish_outbox.py` | Outbox → RabbitMQ publish + retry |
| `test_phase4a_fixes.py` | Phase 4A fix set - exact scope not independently re-derived; read the file before quoting specific coverage claims from it |
| `test_auth_lockdown.py` | Login failure lockout (5 attempts → 15 min lock) |
| `test_event_idempotency.py` | Duplicate `event_id` handling on ingestion |

## 2. Running Individual Files

Each file in the confirmed set can be run alone:

```bash
cd backend
export PYTHONPATH=.
pytest tests/test_token_hashing.py -v
```

Running alone vs. as part of the full group should give the same pass/fail result for these
files, since they are documented as not requiring shared infrastructure. If an individually-run
file behaves differently than when run in the group, that itself is worth investigating (shared
state leaking between tests is a common root cause).

## 3. The Remaining 19 Backend Test Files (Bug B6)

These files exist in `backend/tests/` but have **not** been confirmed to pass, fail, or contain
real assertions as of this writing:

```
test_alerts.py              test_anomaly.py            test_anomaly_benchmark.py
test_audit.py               test_baseline.py           test_day10.py
test_day12.py                test_day13.py              test_electron_agent.py
test_explain.py              test_incidents.py          test_ingestion.py
test_ml_inference.py         test_risk.py               test_risk_day7.py
test_risk_regression.py      test_xgboost.py            test_zara_scenario.py
```

To verify any one of these:

```bash
cd backend
export PYTHONPATH=.
pytest tests/<file>.py -v
```

Some of these (e.g. `test_ml_inference.py`, `test_xgboost.py`, `test_anomaly.py`) likely
require the ML artifacts in `backend/app/ml_artifacts/` to be present - which `CLAUDE.md`
confirms they are - and possibly a database connection, since they test persisted scores. Expect
some of them to need `docker exec bti_backend pytest tests/<file>.py` instead of a bare local
run, if they depend on the containerized Postgres instance. This has not been confirmed either
way; check for a `conftest.py` fixture requiring a DB session before assuming a local run will
work.

`conftest.py` exists in `backend/tests/` and should be read first - it likely defines shared
fixtures (DB session, test client, etc.) that determine which of the 19 files need live
infrastructure.

## 4. Closing Bug B6 - Suggested Procedure

1. Read `backend/tests/conftest.py` to understand shared fixtures and infrastructure
   requirements.
2. For each of the 19 files: read it, run it (locally if possible, else via
   `docker exec bti_backend pytest tests/<file>.py`), and record the result.
3. Update this file's table in §3 with pass/fail counts per file, same format as §1.
4. Update `docs/KNOWN_ISSUES.md` Bug B6 to reflect what was found - resolved, partially
   resolved, or reclassified with specifics (e.g. "12 of 19 pass, 7 fail due to X").

## 5. Running All Backend Tests at Once (Not Yet Validated)

No documented run exists for the bare `pytest` command against the full `backend/tests/`
directory:

```bash
cd backend
export PYTHONPATH=.
pytest tests/ -v
```

Treat this command as **unvalidated** until someone runs it and records the result. It will
likely surface failures or errors in the 19 unverified files; that is expected and is exactly
what Bug B6 asks to be resolved, not a sign this documentation is wrong.

---

*Last updated: 2026-12-03*
