# BTI Platform - Environment Variables Reference

This file lists every environment variable referenced in `SETUP.md`, `CLAUDE.md` Section 12,
and `CHANGELOG.md`, with its purpose, default (if any), and whether it is required.

**No real secret values are written in this file, in `.env.example`, or in any committed
file - placeholders and variable names only.** See the existing `docs/SECRET_MANAGEMENT.md`
for the handling rules around `DB_HMAC_SECRET` specifically; the same handling rules apply
to every secret-bearing variable below.

---

## Core / required

| Variable | Required | Default | Description |
|---|---|---|---|
| `JWT_SECRET_KEY` | Yes | None - insecure `"changeme"` fallback exists in code (see `docs/KNOWN_ISSUES.md` B3; must always be overridden) | JWT signing secret, minimum 16 characters. Generate with `python -c "import secrets; print(secrets.token_hex(32))"`. |
| `DB_HMAC_SECRET` | Yes | None | HMAC-SHA256 key used to hash Electron agent tokens before storage, minimum 32 characters. See `docs/SECRET_MANAGEMENT.md` for rotation and recovery procedure. |
| `JWT_ALGORITHM` | No | Implementation default (not documented as configurable in SETUP.md) | JWT signing algorithm. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | Implementation default | JWT access token lifetime. |

## Database

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes (or equivalent `POSTGRES_*` set) | - | Full database connection string. |
| `POSTGRES_HOST` | No | `postgres` | Hostname inside Docker Compose. |
| `POSTGRES_PORT` | No | `5432` | Port inside Docker Compose (externally mapped to 5433). |
| `POSTGRES_DB` | No | `bti` | Database name. |
| `POSTGRES_USER` | No | `bti_app` | Database user. |
| `POSTGRES_PASSWORD` | Yes in production | `bti_secret_123` (dev default) | Must be changed before any non-local deployment. |

## Messaging and cache

| Variable | Required | Default | Description |
|---|---|---|---|
| `REDIS_URL` | Yes | - | Redis connection string (session cache, rate limiting, TOTP vault sessions). |
| `RABBITMQ_URL` | Yes | - | RabbitMQ connection string for the `raw_events` queue between backend and worker. |

## MinIO (object storage / evidence vault)

| Variable | Required | Default | Description |
|---|---|---|---|
| `MINIO_ENDPOINT` | Yes | `http://minio:9000` | Internal Docker hostname used by backend containers. |
| `MINIO_PUBLIC_ENDPOINT` | Yes for non-local deployments | `http://localhost:9000` | Browser-reachable URL used to build presigned download links. Hardcoding this instead of reading it is Known Issue B4. |
| `MINIO_ACCESS_KEY` | Yes | `minioadmin` (dev default) | MinIO access key - change in production. |
| `MINIO_SECRET_KEY` | Yes | `minioadminpassword` (dev default) | MinIO secret key - change in production. |
| `MINIO_BUCKET` | No | `bti-backups` | Storage bucket name. |

## Email (SMTP)

| Variable | Required | Default | Description |
|---|---|---|---|
| `SMTP_HOST` | No (emails are no-ops if unset) | - | SMTP server hostname (e.g. `smtp.gmail.com`). |
| `SMTP_PORT` | No | - | SMTP port (e.g. `587`). |
| `SMTP_USER` | No | - | SMTP account used to send invite/approval/alert emails. |
| `SMTP_PASSWORD` | No | - | SMTP app password. All email sends in `email_service.py` are no-ops if `SMTP_USER`/`SMTP_PASSWORD` are unset. |

## Alerting and workflow timers

| Variable | Required | Default | Description |
|---|---|---|---|
| `SLACK_WEBHOOK_URL` | No | - | Slack incoming webhook for HIGH/CRITICAL alert dispatch. |
| `CORS_ORIGINS` | Yes for production | `["*"]` in current code (insecure in combination with credentials - see Known Issue B2) | Explicit list of allowed frontend origins. |
| `TOTP_ISSUER` | No | - | Issuer name shown in the TOTP/Authenticator app entry. |
| `FRONTEND_URL` | Yes | `http://localhost:5173` | Base URL used to build links inside outgoing emails. |
| `AUTO_SUSPEND_ALERT_MINUTES` | No | `10` | Minutes before IT Head is notified of a sustained HIGH/CRITICAL risk user. |
| `HEARTBEAT_GRACE_MINUTES` | No | `30` | Minutes of missed agent heartbeat before an alert email is sent. |
| `HEARTBEAT_FORCE_LOGOUT_MINUTES` | No | `60` | Minutes of missed heartbeat before the user's account is marked `suspicious` and JWTs are blacklisted. |
| `VAULT_TOTP_FAIL_LIMIT` | No | `3` | TOTP failures allowed before the storage vault locks. |
| `VAULT_LOCK_MINUTES` | No | `15` | Vault lock duration after exceeding the TOTP failure limit. |

## Frontend (build-time)

| Variable | Required | Default | Description |
|---|---|---|---|
| `VITE_API_URL` | Yes | `http://localhost:8000/api/v1` | Backend API base URL, baked into the frontend bundle at build time (Docker build arg). |

---

## Handling rules

- All variables above are defined by name in `.env.example` with placeholder or safe
  development defaults only - never with production values.
- Production values are set directly in the deployment environment (systemd unit,
  container orchestrator secret, or equivalent), never committed to the repository.
- `DB_HMAC_SECRET` specifically requires coordinated rotation across all backend instances
  sharing the `agent_tokens` table - see `docs/SECRET_MANAGEMENT.md` for the full procedure.
- `JWT_SECRET_KEY` must never be left at its code-level fallback value in any environment
  (Known Issue B3).

*Last updated: 2026-12-03*
