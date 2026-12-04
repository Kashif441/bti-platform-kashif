# BTI Platform - High-Level Design

Design-level view of subsystem responsibilities and the complete event lifecycle, from
ingestion to frontend display. See `SYSTEM_ARCHITECTURE.md` for the actor/subsystem map
and `../ARCHITECTURE.md` for exact container ports and the full DB schema.

---

## 1. Subsystem Responsibilities

| Subsystem | Responsibility |
|-----------|-----------------|
| Electron Agent | Collect 13 CERT-style behavioral features per endpoint hourly; watch filesystem (chokidar) and USB device events; scan new files; upload via HMAC-token-authenticated HTTP |
| FastAPI Backend (`bti_backend`) | Terminate HTTP, authenticate (JWT + TOTP), validate input, persist raw events, write to the transactional outbox, serve all REST endpoints consumed by the frontend |
| RabbitMQ (`bti_rabbitmq`) | Durable queue (`raw_events`) decoupling ingestion from ML inference; ACK/NACK semantics for at-least-once delivery |
| Pipeline Worker (`bti_worker`) | Consume queued events and run the full ML → risk → explain → alert → audit pipeline |
| APScheduler (`bti_scheduler`) | Run all time-based jobs: nightly baseline recompute, 60s SLA escalation sweep, heartbeat monitor, auto-suspension worker, outbox retry |
| PostgreSQL + TimescaleDB | System of record for all entities and time-series behavioral data |
| Redis | JWT session cache, TOTP vault session TTLs, rate-limit counters, one-shot alert-notification flags |
| MinIO | S3-compatible object store for the file evidence vault (M9) |
| React Frontend | Role-gated SPA rendering dashboards, alerts, incidents, SHAP explanations, admin/IT-head workflows |

---

## 2. Event Lifecycle (Ingestion → Display)

```
1.  Electron Agent sends hourly heartbeat
       POST /api/v1/ingestion/events   (HMAC agent-token auth)

2.  Backend validates the agent token
       → hash incoming token with DB_HMAC_SECRET (HMAC-SHA256)
       → compare digest against agent_tokens table
       → reject with 401 on mismatch

3.  Backend persists the raw event
       → writes to raw_events (system of record)
       → writes to a transactional outbox row in the SAME DB transaction
         (guarantees the event is never lost even if the queue publish fails)

4.  Backend returns 202 Accepted immediately
       → HTTP layer never waits on ML inference

5.  Outbox publisher moves the event onto RabbitMQ "raw_events" queue
       → on publish failure, the event stays "pending" in the outbox and the
         scheduler retries publish on its own cycle (see outbox retry job, §3)

6.  Pipeline Worker consumes the event and runs, in order:
       a. XGBoost inference               (xgboost_service.py)
       b. LSTM Autoencoder inference      (lstm_service.py, needs ≥10 days history)
       c. Signal A fusion                 (0.9×LSTM + 0.1×XGB, or XGB-only fallback)
       d. Isolation Forest inference       (isolation_forest_service.py, supplemental)
       e. Baseline deviation               (baseline_service.py)             → Signal B
       f. Context indicators (rule-based)                                   → Signal C
       g. Asset tier lookup                (asset_service.py)                → Signal D
       h. Risk Engine fusion                R = sigmoid(0.40A+0.35B+0.15C+0.10D)
       i. Risk band classification          LOW / MEDIUM / HIGH / CRITICAL
       j. SHAP explanation                  (shap_explainer.py)
       k. MITRE ATT&CK technique mapping     (mitre_mapper.py)
       l. Alert dispatch if HIGH/CRITICAL    (alert_dispatcher.py → SMTP + Slack + DB)
       m. Incident case auto-creation if CRITICAL  (incident_service.py)
       n. Audit log write - always           (audit_service.py, insert-only)
       o. ACK the RabbitMQ message (NACK and requeue on unhandled exception)

7.  Frontend polls/fetches REST endpoints
       GET /risk/scores, /anomaly/scores, /alerts, /incidents, /explain/{event_id}, ...
       → Axios client attaches JWT Bearer token; 401 triggers redirect to /login
```

---

## 3. Scheduled Jobs (APScheduler, `bti_scheduler`)

| Job | Cadence | Purpose |
|-----|---------|---------|
| Baseline recompute | Nightly, 00:00 UTC | Recompute every user's 14-day rolling mean/std across the 7 monitored behavioral dimensions |
| SLA escalation sweep | Every 60s | Re-check unacknowledged HIGH/CRITICAL alerts; auto-escalate or re-dispatch per SLA window |
| Heartbeat monitor | Every 60s | Stage 1 (30 min grace): alert IT Head + Admin if an agent heartbeat has stopped. Stage 2 (60 min force): mark the user `suspicious`, blacklist their JWT in Redis, force logout |
| Auto-suspension worker | Runs as part of the same 60s loop | Phase 1 (10 min): notify IT Heads of a sustained HIGH/CRITICAL risk user with a "Suspend Now" link. Phase 2 (30 min): auto-suspend if no manual action was taken |
| Outbox retry | Periodic (≈30s per `DEMO_GUIDE.md`) | Re-publish any `raw_events_outbox` rows still `pending` after a RabbitMQ outage |

> **Note on discrepancy:** `CLAUDE.md` (2026-11-16 snapshot) describes "auto-suspend CRITICAL
> after 30 min unacked" as a single mechanism, while the security changelog and
> `module-implementation-comparison.md` describe a two-phase 10-min-alert / 30-min-auto-suspend
> design with a separate heartbeat-based suspicious-session mechanism. Treat the two-phase
> description as the more detailed and more recent account; the exact current timer constants
> live in `backend/app/core/config.py` (`AUTO_SUSPEND_ALERT_MINUTES`, `HEARTBEAT_GRACE_MINUTES`,
> `HEARTBEAT_FORCE_LOGOUT_MINUTES`) and should be re-checked there before quoting an exact number
> in a report.

---

## 4. Failure Handling (Design-Level)

| Failure | Design response |
|---------|------------------|
| RabbitMQ unreachable at publish time | Transactional outbox keeps the event `pending`; scheduler retries |
| Pipeline worker throws during processing | Message NACKed and requeued (at-least-once delivery); downstream steps must tolerate reprocessing |
| Duplicate event delivery | Idempotency keyed on `event_id` - a repeat send returns the existing record instead of creating a duplicate |
| Electron Agent cannot reach the backend | Local retry with exponential backoff (1s/2s/4s/...), persistent on-disk queue (`bti-queue.jsonl`) survives process restart |
| LSTM has insufficient history (<10 days) | Signal A fusion falls back to XGBoost-only score rather than failing the pipeline |
| Risk data unavailable for a user | Known bug B5 - the risk endpoint may silently return `is_synthetic: true` fabricated data instead of a clear empty/404 response (see `docs/KNOWN_ISSUES.md`) |

---

*Last updated: 2026-12-03*
