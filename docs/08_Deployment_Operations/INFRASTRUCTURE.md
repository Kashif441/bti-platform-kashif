# BTI Platform - Infrastructure

## 1. Infrastructure Model

All infrastructure is defined as Docker Compose configuration (`docker-compose.yml`) - this file *is* the infrastructure-as-code artifact for this project. There is no Terraform, CloudFormation, Pulumi, or Kubernetes manifest. This is a deliberate choice (Architectural Decision D2, `docs/DECISIONS.md`): the platform targets SMEs who need a self-hosted system with no recurring cloud cost, so every infrastructure dependency (database, message queue, cache, object storage) runs as a container on a single Docker host rather than a managed cloud service.

---

## 2. Container Topology

| Container | Image | Exposed Port(s) | Purpose |
|---|---|---|---|
| `bti_postgres` | `postgres:15` + TimescaleDB extension | 5433 | Primary datastore for all application tables; TimescaleDB extension used for efficient time-series queries on behavioral telemetry (Decision D3) |
| `bti_rabbitmq` | `rabbitmq:3-management` | 5672 (AMQP), 15672 (management UI) | Event queue (`raw_events`) decoupling the ingestion API from ML pipeline processing (Decision D6) |
| `bti_redis` | `redis:7` | 6379 | JWT session cache, rate limiting, short-lived vault TOTP sessions |
| `bti_minio` | `minio/minio` | 9000 (S3-compatible API), 9001 (console) | File evidence vault (M9) - self-hosted object storage, S3 API-compatible |
| `bti_pgadmin` | `pgadmin4` | 5050 | Database administration UI (development convenience; not required for runtime operation) |
| `bti_backend` | `./backend` (custom) | 8000 | FastAPI REST API; loads all 3 ML artifacts (XGBoost, LSTM, Isolation Forest) into memory at startup |
| `bti_worker` | `./backend` (same image, different entrypoint) | - (no exposed port) | RabbitMQ consumer; runs the full ML/risk/alert pipeline per ingested event |
| `bti_scheduler` | `./backend` (same image, different entrypoint) | - (no exposed port) | APScheduler jobs: nightly baseline recompute, alert/heartbeat escalation (every 60s), transactional outbox retry |
| frontend | `./frontend` (custom, Nginx-served build) | 3000 (dev-documented; see note) | React 19 SPA served as a static build behind Nginx |

Note: `CLAUDE.md`'s container table lists the frontend as served separately from the documented port in `SETUP.md` (3000) vs. the Vite dev server default (5173) used when running `npm run dev` directly outside Docker - both are valid depending on whether the frontend is containerized or run in local dev mode. Use 3000 for the Docker Compose deployment path and 5173 for local Vite dev.

`bti_backend`, `bti_worker`, and `bti_scheduler` all build from the same `./backend` Dockerfile/image, differentiated only by their container entrypoint/command. This means a backend code or dependency change requires rebuilding/redeploying all three.

---

## 3. Why No Cloud Dependency

Per Decision D2, the explicit rationale is cost: the SME target market cannot absorb recurring cloud infrastructure costs, and a Docker Compose stack can run on a single affordable VM or even on-premises hardware. This is a conscious trade-off against the scalability a managed cloud stack would offer - see `DEPLOYMENT_GUIDE.md` for the corresponding limitation that horizontal scaling of the backend/worker containers is undemonstrated.

## 4. MinIO as the S3 Substitute

MinIO is used in place of AWS S3 for the M9 secure file evidence vault (confirmed in `docs/module-implementation-comparison.md`'s M9 section - "Uses MinIO (self-hosted S3-compatible) instead of AWS S3. Functionally equivalent for demo; swap credentials for production AWS."). Because MinIO exposes the S3 API, moving to real AWS S3 in a future production deployment is described as a credential swap (`MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY` → AWS IAM credentials, endpoint → AWS S3 regional endpoint) with no application code change required.

## 5. Infrastructure Not Present

To avoid overstating platform maturity, the following are explicitly **not part of the current infrastructure** and should not be assumed when planning a deployment:

- No load balancer or auto-scaling group
- No managed database service (RDS, Cloud SQL, etc.) - PostgreSQL runs as a single container with a Docker volume
- No container orchestration beyond Docker Compose (no Kubernetes, no Swarm)
- No CDN or edge caching layer for the frontend
- No secrets manager integration - secrets are environment variables (see `docs/SECRET_MANAGEMENT.md` and `SETUP.md` section 7)

---

*Last updated: 2026-12-03*
