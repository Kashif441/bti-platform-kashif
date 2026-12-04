# BTI Platform - Development Setup

This is the developer-focused walkthrough for getting BTI Platform running locally. It
summarizes `SETUP.md` at the repository root; see that file for the complete, authoritative
version, and `.env.example` for the full environment variable list. For test execution
details beyond the quick commands below, see `docs/06_Testing/`.

---

## 1. Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Docker Desktop | 4.x+ | Docker Compose v2 required |
| Node.js | 20+ | Required to build the Electron Agent |
| Git | Any | |
| Windows 10/11 | - | Required to run the Electron Agent (`bti-agent.exe`) |

---

## 2. Clone and configure

```bash
git clone <repo-url>
cd bti-platform
cp .env.example .env
```

Edit `.env` and set the two required secrets before starting anything:

```
JWT_SECRET_KEY=<generate with: python -c "import secrets; print(secrets.token_hex(32))">
DB_HMAC_SECRET=<generate with: python -c "import secrets; print(secrets.token_hex(32))">
```

All other values in `.env.example` have safe local-development defaults. Never commit a
`.env` file with real values - see `docs/05_Development/ENVIRONMENT_VARIABLES.md` and the
existing `docs/SECRET_MANAGEMENT.md`.

---

## 3. Start the platform

```bash
docker compose up --build
```

This starts 8 services:

| Service | Port | Description |
|---|---|---|
| PostgreSQL (TimescaleDB) | 5433 | Database |
| RabbitMQ | 5672 / 15672 | Message broker (admin UI login: guest/guest) |
| Redis | 6379 | Session cache |
| MinIO | 9000 / 9001 | Object storage (evidence vault) |
| Backend API | 8000 | FastAPI server |
| Worker | - | ML pipeline consumer (no exposed port) |
| Scheduler | - | Baseline recompute, alert escalation, heartbeat checks |
| Frontend | 3000 | React dashboard (served via Nginx in the container) |
| PgAdmin | 5050 | Database admin UI |

Wait for the backend log line:
```
INFO:bti.main:BTI Platform started successfully
```
Startup takes roughly 30 seconds while the ML models load into memory.

---

## 4. Database migrations

Migrations run automatically inside the Docker container on first start. To run them
manually from outside Docker:

```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
```

---

## 5. Windows development workflow (important)

Docker volume mounts do **not** auto-reload on Windows for this project. After editing
backend code, apply the change by copying the file into the running containers and
restarting them:

```bash
docker cp backend/. bti_backend:/app/
docker restart bti_backend
docker cp backend/. bti_worker:/app/
docker restart bti_worker
```

The frontend container also has no live reload - rebuild it, or run the Vite dev server
directly for active frontend development:

```bash
cd frontend
npm run dev
```
This serves the frontend at `http://localhost:5173` (distinct from the containerized
frontend on port 3000).

---

## 6. Demo accounts

Seeded automatically on first backend start:

| Email | Password | Role |
|---|---|---|
| admin@bti.local | password | Admin |
| ithead@bti.local | password | IT Head |
| analyst@bti.local | password | Analyst |
| employee@bti.local | password | Employee |

Each account requires TOTP setup and security-question setup on first login (scan the QR
code with any TOTP app, e.g. Google Authenticator or Authy).

---

## 7. Electron Agent

### Build

```bash
cd electron-agent
npm install
npm run build
```

Output: `electron-agent/dist/bti-agent.exe` (~70MB portable executable).

Copy it into the backend's distributable bundle:

```bash
cp electron-agent/dist/bti-agent.exe backend/agent_bundle/bti-agent.exe
```

### Install and run

1. Log in to the frontend as any user.
2. Open the **Agent** page in the sidebar and click **Download Agent**.
3. Extract the ZIP and run `bti-agent.exe`.
4. Click **Enable Background Protection**.

---

## 8. Running tests

Full test documentation, expected pass counts, and scope live in `docs/06_Testing/`. Quick
commands for local verification:

### Backend (pytest, no database required for this subset)

```bash
cd backend
export PYTHONPATH=.
pytest tests/test_token_hashing.py tests/test_epr_consumer.py tests/test_phase4b_outbox.py \
       tests/test_publish_outbox.py tests/test_phase4a_fixes.py tests/test_auth_lockdown.py \
       tests/test_event_idempotency.py -q
```
Expected: 182 passed, 9 skipped. The remaining files under `backend/tests/` (17+ total)
cover additional scenarios - see `docs/KNOWN_ISSUES.md` item B6 for the current
verification status of the full suite.

### Electron Agent (Node scripts, no framework harness)

```bash
cd electron-agent
node tests/b7-uploader-retry-test.js    # 20/20
node tests/ti17-backup-failure-test.js  # 11/11
```

### Frontend (Playwright e2e, requires running backend and frontend)

```bash
cd frontend
npx playwright install chromium   # once
npm run test:e2e
```

---

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| `JWT_SECRET_KEY is not configured` on backend start | Set `JWT_SECRET_KEY` in `.env` (minimum 16 characters) |
| `DB_HMAC_SECRET is not configured` on backend start | Set `DB_HMAC_SECRET` in `.env` (minimum 32 characters) |
| File download URLs contain `minio:9000` | Set `MINIO_PUBLIC_ENDPOINT=http://localhost:9000` |
| Frontend shows "Network Error" | Confirm backend is on port 8000; check CORS config in `backend/app/main.py`; confirm `VITE_API_URL` |
| Electron Agent fails to connect | Check `agent-config.json` → `server_url` points to a reachable backend |
| RabbitMQ connection refused at startup | Wait 10-15 seconds; the backend retries automatically |
| Migrations fail on a fresh clone | Confirm all files 001 through the latest are present under `backend/alembic/versions/` |

---

## 10. Production deployment notes

See `docs/08_Deployment_Operations/DEPLOYMENT_GUIDE.md` for the full deployment checklist.
At minimum: set strong unique values for `JWT_SECRET_KEY` and `DB_HMAC_SECRET`, set
`MINIO_PUBLIC_ENDPOINT` to a publicly reachable host, terminate TLS with a reverse proxy
(no HTTPS is configured by default), and change the default `POSTGRES_PASSWORD` and MinIO
credentials.

*Last updated: 2026-12-03*
