# BTI Platform - Troubleshooting

## Startup Issues

### Backend fails to start: "JWT_SECRET_KEY is not configured"
**Cause:** `JWT_SECRET_KEY` is missing from `.env`.
**Fix:** Set it in `.env`, minimum 16 characters. Generate a proper random value with:
```bash
python -c "import secrets; print(secrets.token_hex(32))"
```
Related: see Bug B3 in `docs/KNOWN_ISSUES.md` - the code currently has an insecure `"changeme"` default, so a misconfigured `.env` doesn't always fail loudly. Don't rely on the app refusing to start as your only safety net.

### Backend fails to start: "DB_HMAC_SECRET is not configured"
**Cause:** `DB_HMAC_SECRET` is missing from `.env`.
**Fix:** Set it in `.env`, minimum 32 characters, same generation command as above. See `docs/SECRET_MANAGEMENT.md` for the full implications of this secret before rotating it on an existing deployment - rotating it invalidates every issued agent token.

### RabbitMQ connection refused
**Cause:** RabbitMQ takes 10–15 seconds to fully initialize after container start; the backend may attempt to connect before it's ready.
**Fix:** Usually self-resolving - the backend retries the connection automatically. If it persists beyond ~30 seconds, check `docker compose logs rabbitmq` for a crash loop (commonly a corrupted Docker volume from a previous unclean shutdown).

### Database migrations fail on a fresh clone
**Cause:** Missing migration files - the full chain `001` through the latest (currently up to at least `024`, per the HMAC token migration) must all be present and committed.
**Fix:** Verify `backend/alembic/versions/` has an unbroken sequence with no gaps. A partial clone or a `.gitignore` mistake is the usual culprit.

---

## Runtime Issues

### File downloads return a URL containing `minio:9000` instead of `localhost:9000`
**Cause:** `MINIO_PUBLIC_ENDPOINT` is not set, so the backend falls back to the internal Docker hostname when generating presigned URLs. Related to Bug B4 in `docs/KNOWN_ISSUES.md` (hardcoded `localhost:9000` in some code paths, which has the opposite failure mode - works locally, breaks everywhere else).
**Fix:** Add `MINIO_PUBLIC_ENDPOINT=http://localhost:9000` (or your actual public host) to the backend environment in `docker-compose.yml` or `.env`.

### Frontend shows "Network Error" on API calls
**Cause:** Usually one of: backend not running on port 8000, a CORS rejection, or `VITE_API_URL` pointing at the wrong address.
**Fix:**
1. Confirm the backend is up: `curl http://localhost:8000/docs` should return the Swagger UI.
2. Check `backend/app/main.py` CORS configuration - note Bug B2: `allow_origins=["*"]` combined with `allow_credentials=True` is invalid per the browser CORS spec and silently breaks authenticated requests in some browsers/configurations. This needs code-level correction (explicit origin list), not just an env var change, until B2 is fixed.
3. Verify `VITE_API_URL` matches your backend's actual reachable address - remember this is baked in at frontend build time, not read at runtime.

### Electron Agent fails to connect
**Cause:** `agent-config.json`'s `server_url` field doesn't point to a reachable backend.
**Fix:** For a Docker Compose deployment, this should be `http://localhost:8000/api/v1` (or the deployment's public backend URL if the agent runs off the same host). Confirm the backend is reachable from the agent's machine over the network, not just from `localhost` on the server.

### "My backend fix isn't taking effect" (Windows development)
**Cause:** Docker volume mounts do not auto-reload on Windows. This is not a bug - it's a known platform limitation documented in `docs/ARCHITECTURE.md`.
**Fix:**
```bash
docker cp backend/. bti_backend:/app/
docker restart bti_backend
docker cp backend/. bti_worker:/app/
docker restart bti_worker
```

---

## Failure-Scenario Walkthroughs (from `DEMO_GUIDE.md`)

### Backend temporarily unavailable - Electron Agent behavior
1. `docker compose stop backend`
2. The Electron Agent continues running and creating scan events locally.
3. Upload attempts retry up to 4 times with exponential backoff (1s, 2s, 4s, 8s).
4. After retries are exhausted: the event is marked `completed_no_backup` - no data is lost, but the backup did not complete.
5. `docker compose start backend` - subsequent (and, depending on queue persistence, retried) uploads succeed again.

This demonstrates the agent is resilient to transient backend outages, but it is **not** a guarantee that every event eventually uploads automatically - operators should check for a backlog of `completed_no_backup` entries after any extended backend outage.

### Outbox retry when RabbitMQ is down
1. `docker compose stop rabbitmq`
2. Ingest an event - it is persisted to PostgreSQL but the RabbitMQ publish fails.
3. The event sits in the `raw_events_outbox` table with status `pending` (the transactional outbox pattern - the event is never lost even though the queue publish failed).
4. `docker compose start rabbitmq`
5. The scheduler's outbox retry job picks it up within ~30 seconds, publishes it, and the status flips to `published`.

### Duplicate event handling
Sending the same `event_id` twice (e.g., an agent retry after a timed-out-but-actually-successful request) does not create a duplicate database row - the ingestion endpoint is idempotent on `event_id` and returns the existing record on the second call.

---

## Where to Look Next

If an issue isn't covered here, check (in order):
1. `docker compose logs -f backend` and `-f worker` for stack traces.
2. `docs/KNOWN_ISSUES.md` - the issue may be a known, already-diagnosed bug rather than an environment problem.
3. `docs/ARCHITECTURE.md` for the expected data flow, to localize which stage (ingestion → queue → worker → risk engine → alert) is actually failing.

---

*Last updated: 2026-12-03*
