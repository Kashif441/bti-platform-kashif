# BTI Platform - FYP Demonstration Guide

## Pre-demonstration checklist

- [ ] Docker Desktop running
- [ ] `docker compose up --build` completed (all services healthy)
- [ ] Backend log shows: `✅ BTI Platform started successfully`
- [ ] Frontend accessible at http://localhost:3000
- [ ] `bti-agent.exe` in `backend/agent_bundle/` (or built from `electron-agent/`)
- [ ] All demo accounts seeded (happens automatically on first backend start)

---

## Demo sequence

### Step 1 - Start the platform

```bash
docker compose up --build
```

Expected: 8 services start. Backend takes ~30 seconds to load ML models.

### Step 2 - Log in as Admin

1. Open http://localhost:3000
2. Email: `admin@bti.local` / Password: `password`
3. First login: set up TOTP (scan QR with Authenticator app) and security questions.

**Expected outcome:** Redirect to Dashboard showing risk scores, event counts, and anomaly timeline.

**What to show:** The dashboard pulls live data from the ML pipeline. Even before ingesting events, the system shows the risk baseline and system health.

### Step 3 - Show IT Head workflows

1. Log out from Admin.
2. Log in as `ithead@bti.local` / `password`.
3. Navigate to: Dashboard → Alerts → Heatmap → Assets → Connectors → Audit.

**Expected outcome:** IT Head sees the same management views as Admin.

**What to show:**
- **Heatmap**: Geographical or time-based risk distribution.
- **Assets**: Registered endpoints and their risk tiers.
- **Connectors**: Integration status (VPN, GitLab, Google Drive, Jira, Slack).
- **Audit log**: Immutable record of all platform actions.

### Step 4 - Show Analyst workflows

1. Log out from IT Head.
2. Log in as `analyst@bti.local` / `password`.
3. Navigate to: Dashboard → Alerts → Incidents → User Profiles → Hunt.

**Expected outcome:** Analyst sees risk/anomaly data but NOT management tools (no Heatmap, Assets, Audit, Settings).

**What to show:**
- **User Profiles**: Individual risk scores, behavior baselines, SHAP explanations.
- **Alerts**: Triggered alerts from the pipeline with severity classification.
- **Incidents**: Case management for high-risk events.
- **Hunt**: Natural-language threat hunting queries.

**Key point:** Click any user profile to see the SHAP waterfall chart - this explains which features drove the risk score (e.g., after-hours logins, unusual file access counts).

### Step 5 - Show Employee access restrictions

1. Log out from Analyst.
2. Log in as `employee@bti.local` / `password`.

**Expected outcome:** Employee lands on `/storage` automatically. The sidebar shows only Storage, Agent, and Scans.

**What to show:**
- Try navigating directly to `/dashboard` - PrivateRoute redirects back to `/storage`.
- Try navigating to `/alerts` - same redirect behavior.
- **What to explain:** Backend enforces the same restrictions independently of the frontend. Even a direct API call with an employee JWT returns 403 for management endpoints.

### Step 6 - Ingest synthetic events

Re-login as Admin, then use the backend Swagger UI:

1. Open http://localhost:8000/docs
2. Find `POST /api/v1/ingestion/events`
3. Click "Try it out" and send a synthetic event:

```json
{
  "event_type": "file_access",
  "user_id": "analyst@bti.local",
  "resource": "sensitive_report.pdf",
  "action_type": "copy",
  "bytes_transferred": 15728640
}
```

4. Send 5–10 more events with varied types (`user_logon`, `email_activity`, `http_activity`).

**Expected outcome:** Each returns `{"status": "accepted", "event_id": "..."}`.

**What to explain:**
- The event is persisted to PostgreSQL and published to RabbitMQ atomically via the transactional outbox.
- If RabbitMQ is down, the outbox scheduler retries automatically every 30 seconds.
- Duplicate events (same event_id) are idempotent - the pipeline returns the existing record.

### Step 7 - Show event processing

After ingesting events:

1. Return to the frontend dashboard.
2. Navigate to User Profiles → find `analyst@bti.local`.
3. Show the Risk Score gauge (0–100) and the SHAP explanation chart.

**Expected outcome:** Risk score computed by the 4-signal fusion: ML anomaly (XGBoost + LSTM), baseline deviation, context indicators, asset tier.

**What to explain:**
- Signal A (weight 0.4): XGBoost + LSTM anomaly score.
- Signal B (weight 0.3): Deviation from the user's behavioral baseline.
- Signal C (weight 0.2): Context indicators (after-hours ratio, USB events).
- Signal D (weight 0.1): Asset tier (how sensitive the accessed resources are).
- Final score: sigmoid-normalized to 0–100 for display.

### Step 8 - Show anomaly detection

1. Navigate to the Alerts page.
2. If alerts were generated: show severity (LOW / MEDIUM / HIGH / CRITICAL), trigger reason, and dispatch status (email, Slack).
3. Navigate to Incidents → show how analysts can escalate alerts to full investigations.

**Expected outcome:** HIGH/CRITICAL alerts trigger the auto-escalation scheduler every 10 minutes.

**What to explain:**
- Alert dispatch: email (SMTP) + Slack (webhook). Credentials must be configured in `.env` for real delivery.
- Auto-escalation: If an alert is not acknowledged within `ALERT_ESCALATION_MINUTES` (default 10), severity is promoted.
- Auto-suspend: Users with sustained CRITICAL risk are automatically suspended after `AUTO_SUSPEND_MINUTES`.

### Step 9 - Demonstrate the Electron Agent

1. Find `bti-agent.exe` in `backend/agent_bundle/` (or download from the Agent page).
2. Create `agent-config.json` in the same directory, or download it from the Agent page:

```json
{
  "token": "<your-agent-token>",
  "server_url": "http://localhost:8000/api/v1",
  "user_id": "employee@bti.local"
}
```

3. Run `bti-agent.exe` and click "Enable Background Protection".

**Expected outcome:**
- Agent starts monitoring the filesystem with Chokidar.
- New files trigger a scan pipeline: extension risk → content inspection → VirusTotal (if configured) → feature collection → HTTP upload to backend.
- Failed uploads retry up to 4 times with exponential backoff.
- The persistent queue in `bti-queue.jsonl` survives process restarts.

**What to explain:**
- Each file event creates a `NormalizedEvent` via the backend ingestion API.
- The agent uses HMAC-SHA256 token authentication - the token is stored as a digest; the plaintext is returned only once at provisioning time.
- The agent bundle distributed from the platform includes a per-user token; the exe itself contains no credentials.

### Step 10 - Demonstrate access control enforcement (backend)

Using the Swagger UI at http://localhost:8000/docs:

1. Log in as an employee via `POST /api/v1/auth/login`.
2. Use the returned JWT Bearer token.
3. Try `GET /api/v1/incidents` - returns **403 Forbidden**.
4. Try `GET /api/v1/alerts` - returns **403 Forbidden**.
5. Try `GET /api/v1/storage/browse` - returns **200 OK** (employees have storage access).

**What to explain:** RBAC is enforced at the backend by `require_roles()` decorators on each endpoint - the frontend route guards are UI convenience, not the security boundary.

### Step 11 - Explain the architecture

Draw or point to the architecture diagram and explain the data flow:

```
Electron Agent
    │  HMAC token auth
    ▼
POST /api/v1/ingestion/events
    │  Transactional outbox (Phase 3)
    │  NormalizedEvent → PostgreSQL
    │  RawEventsOutbox → PostgreSQL
    ▼
RabbitMQ (raw_events queue)
    │  ACK on success, NACK on failure
    │  EPR idempotency (Phase 3)
    ▼
Pipeline Worker
    │  15-step pipeline
    │  Risk scoring (4-signal fusion)
    │  Anomaly detection (XGBoost + LSTM)
    │  SHAP explanations
    │  Alert dispatch
    ▼
PostgreSQL (risk_scores, anomaly_scores, alerts, incidents)
    │
    ▼
React Frontend (admin, it_head, analyst, employee views)
```

---

## Demonstrating failure scenarios

### Backend temporarily unavailable

1. Stop the backend: `docker compose stop backend`
2. Run the Electron Agent and create new files.
3. The agent retries up to 4 times with 1s, 2s, 4s backoff.
4. After exhaustion: `done.outcome = 'completed_no_backup'` (delivery still safe - no data lost).
5. Restart: `docker compose start backend` - subsequent files upload successfully.

### Duplicate event handling

Send the same event twice with identical `event_id`:

```bash
curl -X POST http://localhost:8000/api/v1/ingestion/events \
  -H "X-Agent-Token: <your-token>" \
  -H "Content-Type: application/json" \
  -d '{"event_type":"file_access","event_id":"demo-dedup-001","user_id":"analyst@bti.local"}'
```

Send it twice - the second call returns the existing event ID, no duplicate in the database.

### Outbox retry

1. Stop RabbitMQ: `docker compose stop rabbitmq`
2. Ingest an event - it's saved to PostgreSQL but RabbitMQ publish fails.
3. The event stays in `raw_events_outbox` with status `pending`.
4. Restart RabbitMQ: `docker compose start rabbitmq`
5. The scheduler retries within 30 seconds - event is published and status becomes `published`.

---

## Known limitations

| Limitation | Impact | Notes |
|---|---|---|
| SMTP/Slack not configured | Email and Slack alerts not delivered | Configure in `.env` for real delivery |
| VirusTotal API key absent | File scans skip VT check (`vt_checked: false`) | Optional feature |
| Electron Agent requires Windows | Cannot run on Linux/Mac | Built with Electron Builder portable target |
| scikit-learn version | Local 1.5.2 vs Docker 1.6.1 - calibration differs slightly | Tests pass in Docker (correct env) |
| No HTTPS | All traffic unencrypted | Add Nginx TLS termination for production |
| Default credentials in Docker Compose | `minioadmin/minioadminpassword`, `bti_secret_123` | Change in production |
| Frontend no live reload in Docker | Requires rebuild for code changes | Use `npm run dev` during development |

---

## Quick reference commands

```bash
# Start everything
docker compose up --build

# View backend logs
docker compose logs -f backend

# View worker logs
docker compose logs -f worker

# Restart just the backend
docker compose restart backend

# Run backend tests (outside Docker)
cd backend
export PYTHONPATH=.
pytest tests/test_token_hashing.py tests/test_epr_consumer.py tests/test_phase4b_outbox.py \
       tests/test_publish_outbox.py tests/test_phase4a_fixes.py tests/test_auth_lockdown.py \
       tests/test_event_idempotency.py -q

# Run Electron Agent tests
cd electron-agent
node tests/b7-uploader-retry-test.js

# Build Electron Agent
cd electron-agent
npm install && npm run build
```
