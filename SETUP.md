# BTI Platform — Setup Guide

## Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Docker Desktop | 4.x+ | Docker Compose v2 required |
| Node.js | 20+ | For Electron Agent build |
| Git | Any | |
| Windows 10/11 | — | For Electron Agent (bti-agent.exe) |

---

## 1. Clone and configure

```bash
git clone <repo-url>
cd bti-platform
```

Copy the environment template and fill in required secrets:

```bash
cp .env.example .env
```

Edit `.env` and set the following **required** values before starting:

```
JWT_SECRET_KEY=<run: python -c "import secrets; print(secrets.token_hex(32))">
DB_HMAC_SECRET=<run: python -c "import secrets; print(secrets.token_hex(32))">
```

All other values in `.env.example` have safe defaults for local development.

---

## 2. Start the platform

```bash
docker compose up --build
```

This starts:
| Service | Port | Description |
|---|---|---|
| PostgreSQL | 5433 | Database (TimescaleDB) |
| RabbitMQ | 5672 / 15672 | Message broker (admin UI: guest/guest) |
| Redis | 6379 | Cache |
| MinIO | 9000 / 9001 | Object storage (admin UI: minioadmin/minioadminpassword) |
| Backend API | 8000 | FastAPI server |
| Worker | — | Pipeline consumer |
| Scheduler | — | Outbox retry and alert escalation |
| Frontend | 3000 | React dashboard (Nginx) |
| PgAdmin | 5050 | Database admin UI |

Wait until the backend logs show:
```
INFO:bti.main:✅ BTI Platform started successfully
```

---

## 3. Run database migrations

Migrations run automatically via Alembic inside the Docker container on first start.

To run them manually from outside Docker:

```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
```

---

## 4. Access the platform

| URL | Description |
|---|---|
| http://localhost:3000 | Frontend dashboard |
| http://localhost:8000/docs | Backend API docs (Swagger UI) |
| http://localhost:15672 | RabbitMQ management UI |
| http://localhost:9001 | MinIO console |
| http://localhost:5050 | PgAdmin |

---

## 5. Demo accounts

The backend seeds these accounts automatically on first start:

| Email | Password | Role | Access |
|---|---|---|---|
| admin@bti.local | password | Admin | Full access |
| ithead@bti.local | password | IT Head | Full access |
| analyst@bti.local | password | Analyst | Dashboard, Alerts, Incidents, Hunt, Storage, Agent |
| employee@bti.local | password | Employee | Storage, Agent, Scans only |

**First login:** Each account requires TOTP setup and security question setup on first login.
Scan a QR code with any TOTP app (Google Authenticator, Authy, etc.).

---

## 6. Electron Agent setup

### Build the agent

```bash
cd electron-agent
npm install
npm run build
```

Output: `electron-agent/dist/bti-agent.exe` (~70MB portable exe).

Copy it to the agent bundle for backend distribution:

```bash
cp electron-agent/dist/bti-agent.exe backend/agent_bundle/bti-agent.exe
```

### Download and install

1. Log in to the frontend as any user.
2. Navigate to **Agent** in the sidebar.
3. Click **Download Agent**.
4. Extract the ZIP; run **bti-agent.exe**.
5. Click **Enable Background Protection**.

The agent monitors the endpoint and uploads scan results to the backend.

---

## 7. Environment variables reference

### Required

| Variable | Description |
|---|---|
| `JWT_SECRET_KEY` | JWT signing secret. Minimum 16 characters. Generate with `secrets.token_hex(32)`. |
| `DB_HMAC_SECRET` | HMAC-SHA256 secret for agent token storage. Minimum 32 characters. |

### MinIO (object storage)

| Variable | Default | Description |
|---|---|---|
| `MINIO_ENDPOINT` | `http://minio:9000` | Internal Docker hostname. Used by backend containers. |
| `MINIO_PUBLIC_ENDPOINT` | `http://localhost:9000` | Browser-reachable URL for presigned download links. Change for remote deployments. |
| `MINIO_ACCESS_KEY` | `minioadmin` | MinIO access key. |
| `MINIO_SECRET_KEY` | `minioadminpassword` | MinIO secret key. |
| `MINIO_BUCKET` | `bti-backups` | Storage bucket name. |

### Frontend

| Variable | Default | Description |
|---|---|---|
| `VITE_API_URL` | `http://localhost:8000/api/v1` | Backend API URL baked into the frontend at build time. Set as a Docker build arg. |

### Database

| Variable | Default | Description |
|---|---|---|
| `POSTGRES_HOST` | `postgres` | Hostname inside Docker Compose. |
| `POSTGRES_PORT` | `5432` | Port inside Docker Compose. |
| `POSTGRES_DB` | `bti` | Database name. |
| `POSTGRES_USER` | `bti_app` | Database user. |
| `POSTGRES_PASSWORD` | `bti_secret_123` | **Change in production.** |

---

## 8. Troubleshooting

### Backend fails to start with "JWT_SECRET_KEY is not configured"
Set `JWT_SECRET_KEY` in your `.env` file. Minimum 16 characters.

### Backend fails to start with "DB_HMAC_SECRET is not configured"
Set `DB_HMAC_SECRET` in your `.env` file. Minimum 32 characters.

### File downloads return a URL with `minio:9000`
Add `MINIO_PUBLIC_ENDPOINT=http://localhost:9000` to the backend environment in `docker-compose.yml` or `.env`.

### Frontend shows "Network Error" on API calls
Ensure the backend is running on port 8000. Check CORS configuration in `backend/app/main.py`. Verify `VITE_API_URL` matches your backend address.

### Electron Agent fails to connect
Check `agent-config.json` — the `server_url` field must point to a reachable backend. For Docker Compose: `http://localhost:8000/api/v1`.

### RabbitMQ connection refused
Wait for RabbitMQ to fully start (can take 10–15 seconds). The backend retries automatically.

### Database migrations fail on fresh clone
Ensure you have all migration files from 001 through 028. If running from a fresh clone and migrations are missing, check that all files in `backend/alembic/versions/` are committed.

---

## 9. Running tests

### Backend tests (isolated — no database required)

```bash
cd backend
# Activate virtualenv first
export PYTHONPATH=.
pytest tests/test_token_hashing.py tests/test_epr_consumer.py tests/test_phase4b_outbox.py \
       tests/test_publish_outbox.py tests/test_phase4a_fixes.py tests/test_auth_lockdown.py \
       tests/test_event_idempotency.py -q
```

Expected: 182 passed, 9 skipped (all failures indicate missing infrastructure).

### Electron Agent tests

```bash
cd electron-agent
node tests/b7-uploader-retry-test.js    # 20/20
node tests/ti17-backup-failure-test.js  # 11/11
```

### Frontend smoke tests (requires running backend and frontend)

```bash
cd frontend
# Install Playwright browsers first (once):
npx playwright install chromium
# Run tests:
npm run test:e2e
```

---

## 10. Production deployment notes

1. Set strong unique values for `JWT_SECRET_KEY` and `DB_HMAC_SECRET`.
2. Set `MINIO_PUBLIC_ENDPOINT` to the public hostname/IP where MinIO port 9000 is accessible.
3. Set `VITE_API_URL` build arg to the public backend URL.
4. Use a reverse proxy (Nginx/Traefik) to terminate TLS.
5. Do not use `--reload` in the backend `uvicorn` command for production.
6. Set `POSTGRES_PASSWORD` to a strong password.
7. Back up `DB_HMAC_SECRET` alongside the database — losing it makes all issued agent tokens permanently unusable.
