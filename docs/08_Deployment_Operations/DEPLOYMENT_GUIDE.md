# BTI Platform - Deployment Guide

## 1. Deployment Model

BTI Platform is deployed as a **self-hosted Docker Compose stack** (Architectural Decision D2 - see `docs/DECISIONS.md`). There is no cloud provider dependency, no Kubernetes manifests, and no managed-service requirement by design - the target market is SMEs who need an affordable, self-contained deployment with no recurring cloud cost.

There is currently **no automated deployment pipeline** (see `CI_CD.md` for the gap and a proposed pipeline). Deployment today is a manual `docker compose` operation on a single host.

---

## 2. Local / Development Deployment

```bash
git clone <repo-url>
cd bti-platform
cp .env.example .env
# Set JWT_SECRET_KEY and DB_HMAC_SECRET (see SETUP.md section 7)
docker compose up --build
```

This starts 9 services:

| Service | Port(s) | Purpose |
|---|---|---|
| `bti_postgres` | 5433 | PostgreSQL 15 + TimescaleDB - primary datastore |
| `bti_rabbitmq` | 5672 (AMQP), 15672 (UI) | Event queue between backend and worker |
| `bti_redis` | 6379 | Session cache, rate limiting |
| `bti_minio` | 9000 (API), 9001 (Console) | Object storage - file evidence vault |
| `bti_pgadmin` | 5050 | Database administration UI |
| `bti_backend` | 8000 | FastAPI REST API |
| `bti_worker` | - | RabbitMQ consumer running the ML pipeline |
| `bti_scheduler` | - | APScheduler - baseline recompute, alert escalation, outbox retry |
| frontend (Nginx) | 3000 | React dashboard |

Wait for the backend log line `✅ BTI Platform started successfully` before using the platform - ML model loading takes roughly 30 seconds.

### Windows development quirk - no auto-reload

Docker volume mounts on Windows do **not** auto-reload backend code changes. After editing backend code, the change must be pushed into the running containers manually:

```bash
docker cp backend/. bti_backend:/app/
docker restart bti_backend
docker cp backend/. bti_worker:/app/
docker restart bti_worker
```

This applies to `bti_backend` and `bti_worker` (both run from the `./backend` image). Forgetting this step is a common source of "my fix isn't taking effect" confusion during development.

---

## 3. Production Deployment Notes

These are the explicit production hardening steps from `SETUP.md` section 10. None of this is automated - each step is a manual pre-launch checklist item:

1. **Set strong, unique secrets.** `JWT_SECRET_KEY` and `DB_HMAC_SECRET` must not use the insecure defaults. Generate with `python -c "import secrets; print(secrets.token_hex(32))"`. See Bug B3 in `docs/KNOWN_ISSUES.md` - the backend currently falls back to `"changeme"` for `JWT_SECRET_KEY` if unset, which is a critical vulnerability in any environment where `.env` is misconfigured.
2. **Set `MINIO_PUBLIC_ENDPOINT`** to the publicly reachable host/IP where MinIO's API port (9000) is accessible. Without this, presigned download URLs are generated with the internal Docker hostname and fail for every client outside the Docker network (Bug B4).
3. **Set the `VITE_API_URL` build arg** to the public backend URL. This is baked into the frontend bundle at build time - it cannot be changed at runtime after the image is built.
4. **Put a reverse proxy in front** (Nginx or Traefik) to terminate TLS. The platform has no built-in HTTPS - all traffic is unencrypted by default (see `TROUBLESHOOTING.md` and known limitations).
5. **Do not run `uvicorn --reload`** in production - it is a development-only flag that adds overhead and file-watching behavior unsuitable for a production process.
6. **Set a strong `POSTGRES_PASSWORD`.** The Docker Compose default (`bti_secret_123`) is for local development only.
7. **Back up `DB_HMAC_SECRET` alongside the database.** Losing this secret makes every previously issued Electron agent token permanently unverifiable - see `BACKUP_RECOVERY.md` and `docs/SECRET_MANAGEMENT.md`.

Also resolve the open CORS misconfiguration (Bug B2 - `allow_origins=["*"]` combined with `allow_credentials=True` violates the browser CORS spec and will break authenticated requests in a real deployment) before going live. Replace the wildcard with an explicit list of allowed origins via `CORS_ORIGINS`.

### No cloud / Kubernetes path

There is no Helm chart, Kubernetes manifest, or cloud-specific deployment target (AWS ECS, Azure Container Apps, etc.) in this repository. A production deployment today means running `docker compose` on a single VM or bare-metal host with the hardening steps above applied. Horizontal scaling of `bti_backend` or `bti_worker` beyond a single container each is not demonstrated or documented.

---

*Last updated: 2026-12-03*
