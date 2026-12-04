# BTI Platform - Monitoring & Logging

## Honest Current State

This document intentionally describes only what exists. There is **no centralized structured logging stack** (no ELK/Loki) and **no metrics or alerting stack** (no Prometheus/Grafana or equivalent) evidenced anywhere in this repository. This is a real gap for anything beyond a local FYP demo and is called out explicitly rather than implied away.

---

## 1. What Exists Today

### Container logs (stdout/stderr only)

The only logging mechanism currently in place is each container's own stdout/stderr, viewable through Docker Compose:

```bash
docker compose logs -f backend
docker compose logs -f worker
docker compose logs -f scheduler
```

There is no log aggregation across containers, no log rotation policy documented, and no persistence of logs beyond Docker's own container log driver defaults (which, left unconfigured, can grow unbounded on a long-running host).

### The one health signal to watch for

On startup, the backend log emits:

```
INFO:bti.main:✅ BTI Platform started successfully
```

This is the de facto "is the platform ready" signal used in `SETUP.md` and `DEMO_GUIDE.md`. There is no dedicated `/health` or `/ready` HTTP endpoint documented elsewhere in the doc set reviewed - operators are expected to watch the log line or just wait ~30 seconds for ML model loading to finish.

### RabbitMQ management UI

`http://localhost:15672` (default guest/guest credentials in Docker Compose) gives queue depth, consumer count, and message rate for the `raw_events` queue. This is RabbitMQ's own built-in UI, not something BTI-specific - but it is the only place to observe whether the ML pipeline worker is keeping up with ingestion volume.

### MinIO console

`http://localhost:9001` gives bucket browsing and basic storage metrics for the file evidence vault. Again, this is MinIO's own built-in console, not a BTI-specific dashboard.

### pgAdmin

`http://localhost:5050` gives direct database inspection - useful for ad hoc verification of risk scores, alerts, and audit log entries, but it is a manual query tool, not a monitoring dashboard.

---

## 2. What Does Not Exist (Gap)

| Capability | Status |
|---|---|
| Centralized/structured logging (JSON logs, log shipping) | Not implemented |
| Metrics collection (request latency, pipeline throughput, queue lag over time) | Not implemented |
| Alerting on infrastructure failure (e.g., worker down, DB unreachable) | Not implemented - this is distinct from the platform's own threat *alerting* (M6), which notifies on detected insider-threat risk, not on infrastructure health |
| Dashboards (Grafana or similar) | Not implemented |
| Distributed tracing | Not implemented |
| Log retention/rotation policy | Not documented |

This matters operationally: if `bti_worker` silently stops consuming from RabbitMQ, the only symptom today is a growing queue depth visible manually in the RabbitMQ UI - nothing pages anyone.

---

## 3. Recommended Future Work (Not Implemented - Proposal Only)

- Add a lightweight stack appropriate to a self-hosted SME deployment: Prometheus + Grafana via two more Docker Compose services, scraping FastAPI metrics (e.g., via `prometheus-fastapi-instrumentator`) and RabbitMQ's Prometheus plugin.
- Add a basic `/health` endpoint to `bti_backend` that checks DB, Redis, and RabbitMQ connectivity, usable by a container orchestrator's healthcheck and by a future uptime monitor.
- Configure Docker's `json-file` log driver with explicit `max-size`/`max-file` limits in `docker-compose.yml` to prevent unbounded log growth - a one-line config change that costs nothing and closes a real operational risk.
- Add structured (JSON) logging to the backend so logs are machine-parseable if a log shipper is added later.

---

*Last updated: 2026-12-03*
