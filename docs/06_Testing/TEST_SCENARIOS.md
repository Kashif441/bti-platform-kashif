# BTI Platform - Test Scenarios

End-to-end scenarios worth exercising manually or via e2e automation. These are drawn directly
from `DEMO_GUIDE.md`'s demo sequence and its "Demonstrating failure scenarios" section - they
are known-working walkthroughs (used for FYP demonstration), not newly invented test cases, so
they carry a higher confidence level than the illustrative cases in [TEST_CASES.md](TEST_CASES.md).

---

## 1. Role-Based Access Control Scenarios

### Scenario: Employee RBAC enforcement at the backend

**Steps:**
1. Log in as `employee@bti.local` via `POST /api/v1/auth/login`.
2. Using the returned JWT, call `GET /api/v1/incidents`.
3. Using the same JWT, call `GET /api/v1/alerts`.
4. Using the same JWT, call `GET /api/v1/storage/browse`.

**Expected results:**
- Step 2 → `403 Forbidden`
- Step 3 → `403 Forbidden`
- Step 4 → `200 OK`

**Why this matters:** confirms RBAC is enforced server-side via `require_roles()`, independent
of the frontend route guards, which are UI convenience only (per `DEMO_GUIDE.md` Step 10).

### Scenario: Employee frontend redirect behavior

**Steps:**
1. Log in to the frontend as `employee@bti.local`.
2. Confirm automatic landing on `/storage`.
3. Manually navigate the browser to `/dashboard`.
4. Manually navigate the browser to `/alerts`.

**Expected results:** both manual navigations redirect back to `/storage`; sidebar shows only
Storage, Agent, and Scans links.

---

## 2. Account Lifecycle Scenarios

### Scenario: Invite → set password → admin approval

**Steps:**
1. IT Head or Admin creates a user via `POST /users` (no password supplied).
2. New user receives invite email (no-op if SMTP not configured - see §5 of this doc).
3. New user visits `/set-password?token=<invite_token>` and sets a password meeting the
   complexity rule (8–128 chars, upper/lower/digit/special).
4. Account moves to `pending_approval`; Admin is notified.
5. Admin calls `POST /auth/approve-user`.

**Expected results:** account status transitions `pending_invite` → `pending_approval` →
`active`. Login before step 5 returns a 403 with an "awaiting admin approval" message, not a
token.

### Scenario: Suspicious-user security challenge and reactivation

**Steps:**
1. User's account is auto-suspended (CRITICAL alert unacked past the SLA window) or marked
   `suspicious` (heartbeat stopped > 60 min).
2. User visits `/security-challenge`, answers their 3 security questions correctly.
3. Account moves to `under_review`; IT Head is notified.
4. IT Head calls `POST /auth/reactivate-user`.

**Expected results:** account status transitions `suspended`/`suspicious` → `under_review` →
`active`. Incorrect security answers do not advance the state.

---

## 3. Ingestion & Pipeline Resilience Scenarios

### Scenario: Duplicate event submission (idempotency)

**Steps:**
1. `curl -X POST http://localhost:8000/api/v1/ingestion/events -H "X-Agent-Token: <token>" -d '{"event_type":"file_access","event_id":"demo-dedup-001", ...}'`
2. Repeat the identical request.

**Expected results:** both calls return `202`/`accepted`; the second call returns the same
`event_id` as the first; exactly one row exists in the events table for that `event_id`.

### Scenario: RabbitMQ unavailable - outbox retry

**Steps:**
1. `docker compose stop rabbitmq`
2. Ingest an event via the API.
3. Confirm the event is persisted to PostgreSQL but the row in `raw_events_outbox` has status
   `pending`.
4. `docker compose start rabbitmq`
5. Wait up to 30 seconds.

**Expected results:** outbox row transitions from `pending` to `published` without manual
intervention or data loss.

### Scenario: Backend unavailable - agent upload retry

**Steps:**
1. `docker compose stop backend`
2. Run the Electron Agent; create new monitored files.
3. Observe agent retry attempts.
4. `docker compose start backend`

**Expected results:** agent retries up to 4 times with exponential backoff (1s, 2s, 4s per
`DEMO_GUIDE.md`). If retries exhaust before the backend returns, outcome is
`completed_no_backup` - queued locally in `bti-queue.jsonl`, not lost. Once the backend is back,
subsequent uploads succeed; previously queued items should drain.

---

## 4. ML Pipeline & Risk Scenarios

### Scenario: End-to-end risk scoring on a freshly ingested event

**Steps:**
1. Ingest 5–10 synthetic events for a user via Swagger UI (`POST /ingestion/events`), varying
   `event_type` (`file_access`, `user_logon`, `email_activity`, `http_activity`).
2. Open the user's profile in the frontend dashboard.
3. Inspect the Risk Score gauge and SHAP waterfall chart.

**Expected results:** risk score reflects 4-signal fusion (`R = 0.40A + 0.35B + 0.15C + 0.10D`,
sigmoid-normalized to 0–100); SHAP chart lists top contributing features (e.g. after-hours
logins, file access counts) consistent with the ingested events.

### Scenario: HIGH/CRITICAL alert → escalation → incident

**Steps:**
1. Trigger a HIGH or CRITICAL risk score (via synthetic high-risk events).
2. Observe alert creation and dispatch status (email/Slack - no-op if SMTP/Slack unconfigured).
3. Leave the alert unacknowledged past the escalation window.
4. Check for incident auto-creation on CRITICAL.

**Expected results:** alert severity/dispatch status visible on the Alerts page; escalation
promotes severity or triggers the IT Head suspension-alert flow after the documented window
(note: `CLAUDE.md` and `CHANGELOG.md` describe slightly different windows - 30 min single-stage
vs. a 10-min-alert/30-min-suspend two-stage model; confirm which is actually running before
writing an automated assertion on timing).

---

## 5. Known Limitations That Affect Scenario Outcomes

These are documented in `DEMO_GUIDE.md` and should be accounted for when running any scenario
above, so a "failure" isn't mistaken for a real regression:

| Limitation | Effect on scenarios |
|------------|----------------------|
| SMTP/Slack not configured | Alert dispatch scenarios will show no actual email/Slack delivery - check the DB/audit log instead of an inbox |
| VirusTotal API key absent | File-scan scenarios skip VT check (`vt_checked: false`) |
| No HTTPS | All scenarios run over plaintext HTTP in local dev |
| scikit-learn version mismatch (local 1.5.2 vs Docker 1.6.1) | Run ML-pipeline scenarios inside Docker, not against a local venv, for correct calibration |
| Frontend has no live reload in Docker | Rebuild the frontend container after any frontend code change before re-running a UI scenario |

---

*Last updated: 2026-12-03*
