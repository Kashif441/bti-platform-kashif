# Behavioral Threat Intelligence (BTI) — Detailed Engineering Execution Specification for M. Kashif Saleem

**Prepared for:** M. Kashif Saleem (Lead Backend / Core Platform & Data Engineering)  
**Project:** Behavioral Threat Intelligence (BTI) SME-Focused Risk, Threat, and Detection Platform  
**Version:** 1.0 — Execution Blueprint  

---

## 1. Executive Summary & Ownership Scope

M. Kashif Saleem is responsible for the foundational data infrastructure, core authentication/RBAC layer, log ingestion and normalization pipelines, internal asset intelligence, user behavioral baselining, departmental risk aggregation views, and the desktop watcher client for secure cloud backup.

### Assigned Modules & Sprint Timeline

| Module ID | Module Name | Sprint | Core Description |
|---|---|---|---|
| **Auth & RBAC** | Cross-Cutting Authentication & Role Enforcement | **Sprint 1 (Immediate)** | JWT access & refresh token management, role-based dependencies (`analyst`, `manager`, `team_lead`, `hod`, `admin`), profile resolution. |
| **M1** | Log Ingestion & Identity Monitor | **Sprint 1** | Ingestion webhooks for 5 enterprise sources, CERT v4.2 dataset loader, manual file uploader fallback, RabbitMQ decoupling, and normalization service. |
| **M1.1** | Internal Asset Intelligence Layer | **Sprint 1** | Asset sensitivity tier registry ($1$ to $4$), deterministic $D$-score assignment, automated pipeline enrichment, and synthetic event generator. |
| **M2** | Behavioral Baseline Engine | **Sprint 2** | Rolling 14-day statistical profiles ($Z$-scores for login time, file volume, session duration), cold-start logic, nightly cron recomputation, role reset. |
| **M8** | Departmental Risk Heatmap | **Sprint 4** | Cross-table SQL aggregation of normalized threat scores by department, cached real-time metrics, drill-down trend lines, and Next.js Recharts matrix. |
| **M9 (Client)** | Campus Secure Cloud Storage (Electron Agent) | **Sprint 5** | Cross-platform desktop file watcher (Chokidar), consent dialogue UI, and multipart streaming agent to the S3 backup vault. |

---

## 2. Complete File Responsibility Directory

Every file designated below is directly authored, configured, or integrated by M. Kashif Saleem. Code must align exactly with the project root: `bti-platform/`.

```
bti-platform/
├── backend/
│   ├── app/
│   │   ├── core/
│   │   │   ├── config.py                               # Settings (BaseSettings), JWT secrets, queues
│   │   │   ├── security.py                             # create/verify JWT tokens, require_role() guards
│   │   │   └── rabbitmq.py                             # aio-pika connection pool, publish/consume helpers
│   │   ├── models/
│   │   │   ├── user.py                                 # User, Department models (Role enum)
│   │   │   ├── event.py                                # RawEvent, NormalizedEvent (TimescaleDB hypertable)
│   │   │   ├── asset.py                                # AssetRegistry model
│   │   │   └── baseline.py                             # UserBaseline model
│   │   ├── schemas/
│   │   │   ├── auth_schema.py                          # Login, Refresh, TokenPayload, UserProfile schemas
│   │   │   ├── event_schema.py                         # Webhook inputs, NormalizedEvent schema
│   │   │   ├── asset_schema.py                         # Asset create, update, query schemas
│   │   │   └── baseline_schema.py                      # Baseline readout, deviation, reset schemas
│   │   ├── api/
│   │   │   └── v1/
│   │   │       └── endpoints/
│   │   │           ├── auth.py                         # /login, /refresh, /me
│   │   │           ├── ingestion.py                    # /logs/*, /upload, /cert-dataset/import, /status
│   │   │           ├── assets.py                       # /register, /, /{id}, /simulate
│   │   │           ├── baseline.py                     # /{user_id}, /recompute, /reset, /deviation
│   │   │           └── heatmap.py                      # /departments, /{dept}/trend, /refresh
│   │   ├── services/
│   │   │   ├── ingestion_service.py                    # Raw event parsing, schema validation, persistence
│   │   │   ├── asset_service.py                        # enrich_event_with_tier(), default Tier 3 fallback
│   │   │   ├── baseline_service.py                     # compute_baseline(), compute_deviation(), Z-scores
│   │   │   ├── heatmap_service.py                      # aggregate_by_department(), in-memory/Redis TTL cache
│   │   │   └── connectors/
│   │   │       ├── vpn_connector.py                    # VPN webhook normalization
│   │   │       ├── gitlab_connector.py                 # GitLab webhook normalization
│   │   │       ├── gdrive_connector.py                 # Google Drive webhook normalization
│   │   │       ├── jira_connector.py                   # Jira webhook normalization
│   │   │       ├── slack_connector.py                  # Slack webhook normalization
│   │   │       └── cert_dataset_loader.py              # CERT Insider Threat Dataset v4.2 batch parser
│   │   └── workers/
│   │       ├── log_consumer.py                         # RabbitMQ consumer dispatching raw logs
│   │       └── baseline_recompute_worker.py            # APScheduler / Cron rolling 14-day job
│   ├── alembic/
│   │   └── versions/                                   # Migrations: users, depts, events, assets, baselines
│   └── tests/
│       ├── test_auth.py                                # JWT auth, token expiration, role enforcement tests
│       ├── test_ingestion.py                           # Webhook ingress, normalization, schema fidelity tests
│       ├── test_assets.py                              # Asset registry CRUD, tier enrichment tests
│       ├── test_baseline.py                            # Baseline rolling calculations, Z-score deviation tests
│       └── test_heatmap.py                             # Heatmap department aggregation & trend tests
├── frontend/
│   ├── app/
│   │   ├── settings/connectors/page.tsx                # Connector health status & manual CSV/JSON uploader
│   │   ├── assets/page.tsx                             # Asset Registry Admin UI (CRUD table + Tier tags)
│   │   └── heatmap/page.tsx                            # Departmental Risk Heatmap Matrix page
│   └── components/
│       └── charts/
│           └── RiskHeatmapGrid.tsx                     # Recharts green/yellow/red department risk visualizer
├── electron-agent/
│   ├── package.json                                    # Desktop agent manifest (chokidar, axios, form-data)
│   ├── main.js                                         # Electron lifecycle & user permission consent modal
│   ├── watcher.js                                      # Chokidar local directory event monitoring engine
│   ├── uploader.js                                     # Multipart streaming uploader to /storage/backup
│   └── preload.js                                      # Secure renderer-process bridge
└── data/
    └── synthetic_asset_simulator.py                    # Synthetic event generator across Tiers 1–4
```

---

## 3. Database Architecture & Migrations (Kashif's Tables)

All tables run inside PostgreSQL 15 with the TimescaleDB extension enabled. Kashif must implement and apply the Alembic migrations establishing these primary tables and constraints.

### 3.1 `departments`
```sql
CREATE TABLE departments (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);
```

### 3.2 `users`
```sql
CREATE TYPE user_role_enum AS ENUM ('analyst', 'manager', 'team_lead', 'hod', 'admin');

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    department_id INT REFERENCES departments(id) ON DELETE SET NULL,
    role user_role_enum NOT NULL DEFAULT 'analyst',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 3.3 `raw_events`
```sql
CREATE TABLE raw_events (
    id BIGSERIAL PRIMARY KEY,
    source VARCHAR(50) NOT NULL, -- 'vpn', 'gitlab', 'gdrive', 'jira', 'slack', 'cert_dataset'
    payload JSONB NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 3.4 `asset_registry`
```sql
CREATE TABLE asset_registry (
    id SERIAL PRIMARY KEY,
    resource_identifier VARCHAR(500) NOT NULL UNIQUE,
    resource_type VARCHAR(50) NOT NULL, -- 'file', 'db', 'repo', 'drive_folder'
    sensitivity_tier INT NOT NULL CHECK (sensitivity_tier BETWEEN 1 AND 4),
    d_score FLOAT NOT NULL CHECK (d_score >= 0.0 AND d_score <= 1.0),
    created_by INT REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_asset_identifier ON asset_registry(resource_identifier);
```

### 3.5 `normalized_events` (TimescaleDB Hypertable)
```sql
CREATE TABLE normalized_events (
    id BIGSERIAL,
    raw_event_id BIGINT REFERENCES raw_events(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    event_type VARCHAR(50) NOT NULL, -- 'login', 'file_access', 'push', 'download', 'message'
    resource_identifier VARCHAR(500),
    asset_tier INT DEFAULT 3,
    event_time TIMESTAMPTZ NOT NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    PRIMARY KEY (id, event_time)
);
-- Convert to TimescaleDB hypertable partitioned by 7-day chunks
SELECT create_hypertable('normalized_events', 'event_time', chunk_time_interval => INTERVAL '7 days');
CREATE INDEX idx_norm_events_user_time ON normalized_events(user_id, event_time DESC);
```

### 3.6 `user_baselines`
```sql
CREATE TABLE user_baselines (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE UNIQUE,
    window_start DATE NOT NULL,
    window_end DATE NOT NULL,
    avg_login_time TIME NOT NULL,           -- e.g., '08:30:00'
    avg_file_access_count FLOAT NOT NULL,  -- per day average
    avg_session_duration_min FLOAT NOT NULL,
    stddev_login_time FLOAT NOT NULL,      -- standard deviation in minutes
    stddev_file_access FLOAT NOT NULL,
    last_reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_baselines_user_id ON user_baselines(user_id);
```

---

## 4. Module-by-Module Technical Specifications

---

### Module 0.2: Cross-Cutting Authentication & RBAC Layer (Sprint 1)

Kashif implements the foundational access control mechanism upon which all endpoints across the platform depend.

#### Roles & Permissions Hierarchy
*   `analyst`: Read-only access to events, anomalies, risk scores; create incidents.
*   `manager`: All `analyst` permissions + acknowledge alerts, reset baselines, close incidents.
*   `team_lead` / `hod`: All `manager` permissions + read access to restricted file vaults (M9).
*   `admin`: Full access across platform; register assets, tune risk weights, force recomputes.

#### Files
*   `backend/app/core/security.py`: Password hashing using `passlib[bcrypt]`, JWT token encoding and decoding using `python-jose`, and dependency functions:
    *   `get_current_user(token: str = Depends(oauth2_scheme)) -> User`
    *   `require_role(allowed_roles: List[str]) -> Callable`
*   `backend/app/api/v1/endpoints/auth.py`
*   `backend/app/models/user.py`
*   `backend/app/schemas/auth_schema.py`

#### API Endpoints Contract

##### 1. POST `/api/v1/auth/login`
Exchanges user credentials for short-lived access and long-lived refresh tokens.
*   **Request (`application/json`):**
    ```json
    {
      "email": "bilal@acme.com",
      "password": "SecurePassword123!"
    }
    ```
*   **Response (200 OK):**
    ```json
    {
      "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
      "token_type": "bearer",
      "role": "manager"
    }
    ```

##### 2. POST `/api/v1/auth/refresh`
Issues a new JWT access token given an unexpired refresh token.
*   **Request (`application/json`):**
    ```json
    {
      "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
    ```
*   **Response (200 OK):**
    ```json
    {
      "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
    }
    ```

##### 3. GET `/api/v1/auth/me`
Retrieves identity profile of authenticated requester.
*   **Headers:** `Authorization: Bearer <access_token>`
*   **Response (200 OK):**
    ```json
    {
      "id": 12,
      "full_name": "Bilal Ahmed",
      "email": "bilal@acme.com",
      "role": "manager",
      "department": "Finance"
    }
    ```

---

### Module 1: Log Ingestion & Identity Monitor (Sprint 1)

Kashif implements ingress hooks for external tools, message decoupling with RabbitMQ, and standardizes disparate payloads into a unified format.

#### Canonical Normalized Event Schema
All connectors and file loaders must normalize incoming records into this JSON shape:
```json
{
  "user_id": 45,
  "source": "gitlab",
  "event_type": "push",
  "resource_identifier": "repo:core-api",
  "event_time": "2026-09-10T10:30:00Z",
  "metadata": {
    "commit_count": 3,
    "branch": "main",
    "ip_address": "192.168.1.50",
    "device_id": "DVC-102"
  }
}
```

#### RabbitMQ Architecture
*   **Exchange:** `log_events` (Type: `topic`)
*   **Routing Keys:** `log.vpn`, `log.gitlab`, `log.gdrive`, `log.jira`, `log.slack`, `log.manual`
*   **Worker:** `backend/app/workers/log_consumer.py` binds individual queues to `log_events`, fetches raw payloads, delegates to `ingestion_service.normalize_event()`, calls `asset_service.enrich_event_with_tier()`, and commits to `normalized_events`.

#### API Endpoints Contract

##### 1. POST `/api/v1/ingestion/logs/{source}`
Webhook listeners for `vpn`, `gitlab`, `gdrive`, `jira`, and `slack`.
*   **Example (VPN Webhook) — Request (`application/json`):**
    ```json
    {
      "user_email": "ahmed@acme.com",
      "action": "login",
      "device_id": "DVC-102",
      "ip_address": "10.0.8.23",
      "timestamp": "2026-09-10T09:00:00Z"
    }
    ```
*   **Processing:**
    1. Look up user by `user_email` to resolve `user_id`.
    2. Persist directly to `raw_events` table.
    3. Publish message containing `{ "raw_event_id": id, "source": "vpn", "payload": {...} }` to RabbitMQ exchange `log_events` with key `log.vpn`.
*   **Response (200 OK):**
    ```json
    {
      "status": "queued",
      "raw_event_id": 88231
    }
    ```

##### 2. POST `/api/v1/ingestion/upload`
Manual fallback CSV/JSON uploader used if live webhooks fail or SME networks operate offline.
*   **Headers:** `Authorization: Bearer <token>` (Role: `admin` or `manager`)
*   **Content-Type:** `multipart/form-data`
*   **Parameters:** `file: UploadFile`, `source: str`
*   **Response (200 OK):**
    ```json
    {
      "status": "processed",
      "rows_ingested": 1520,
      "rows_failed": 3,
      "failure_reasons": [
        { "row": 42, "error": "Unknown user_email: invalid@unknown.com" }
      ]
    }
    ```

##### 3. POST `/api/v1/ingestion/cert-dataset/import`
Batch imports the CERT Insider Threat Dataset v4.2 CSV files (`logon.csv`, `file.csv`, `http.csv`, `device.csv`, `email.csv`).
*   **Headers:** `Authorization: Bearer <token>` (Role: `admin`)
*   **Process:** Handled by `backend/app/services/connectors/cert_dataset_loader.py` as an asynchronous background task. Maps CERT fields (`user`, `date`, `activity`, `pc`, `filename`) directly to `normalized_events` tagged with `source="cert_dataset"`.
*   **Response (200 OK):**
    ```json
    {
      "status": "started",
      "job_id": "cert-import-2026-09-10"
    }
    ```

##### 4. GET `/api/v1/ingestion/status`
Real-time connector heartbeat endpoint for administrative monitoring.
*   **Response (200 OK):**
    ```json
    {
      "vpn": { "last_event": "2026-09-10T10:59:00Z", "status": "healthy", "queue_lag": 0 },
      "gitlab": { "last_event": "2026-09-10T10:45:12Z", "status": "healthy", "queue_lag": 0 },
      "gdrive": { "last_event": "2026-09-09T18:00:00Z", "status": "degraded", "queue_lag": 14 },
      "jira": { "last_event": "2026-09-10T11:00:00Z", "status": "healthy", "queue_lag": 0 },
      "slack": { "last_event": "2026-09-10T11:02:15Z", "status": "healthy", "queue_lag": 0 }
    }
    ```

#### Frontend Implementation
*   `frontend/app/settings/connectors/page.tsx`: Connectors dashboard showing live health status badges, last event timestamps, and a drag-and-drop CSV/JSON upload modal with validation feedback.

---

### Module 1.1: Internal Asset Intelligence Layer (Sprint 1)

Cross-references event target resources against the internal sensitivity registry, producing **Signal D** for Abdul Moueed's risk engine.

#### Sensitivity Tier Mapping
Kashif hardcodes this dictionary inside `backend/app/services/asset_service.py`:
```python
TIER_SCORE_MAP = {
    1: 1.0,  # Critical: Source code repos, payroll database, production credentials, PII
    2: 0.7,  # Confidential: Project roadmaps, HR records, internal financial statements
    3: 0.4,  # Internal: Wikis, general engineering docs, internal Slack channels (Default)
    4: 0.1   # Public: Published documentation, marketing assets, public repos
}
```

#### API Endpoints Contract

##### 1. POST `/api/v1/assets/register`
Admin registers a sensitive asset identifier.
*   **Request (`application/json`):**
    ```json
    {
      "resource_identifier": "s3://finance/Payroll_Q3_Final.xlsx",
      "resource_type": "file",
      "sensitivity_tier": 1
    }
    ```
*   **Response (200 OK):**
    ```json
    {
      "id": 331,
      "resource_identifier": "s3://finance/Payroll_Q3_Final.xlsx",
      "resource_type": "file",
      "sensitivity_tier": 1,
      "d_score": 1.0
    }
    ```

##### 2. GET `/api/v1/assets`
Lists registered assets with optional query filtering (`?tier=1&resource_type=file`).

##### 3. GET `/api/v1/assets/{asset_id}` & PUT `/api/v1/assets/{asset_id}`
Retrieves or updates asset metadata and assigned sensitivity tier.

##### 4. DELETE `/api/v1/assets/{asset_id}`
Deletes an asset from the registry. Any future unmatched logs touching this resource fall back cleanly to Tier 3 ($D = 0.4$).

##### 5. POST `/api/v1/assets/simulate`
Invokes `data/synthetic_asset_simulator.py` to inject mock file activities across all 4 tiers for end-to-end integration testing.
*   **Request (`application/json`):**
    ```json
    {
      "event_count": 500,
      "seed": 42
    }
    ```
*   **Response (200 OK):**
    ```json
    {
      "status": "started",
      "job_id": "asset-sim-01"
    }
    ```

#### Core Service Logic: `asset_service.enrich_event_with_tier()`
Called internally by `log_consumer.py` for every normalized event:
```python
def enrich_event_with_tier(db: Session, resource_identifier: str) -> tuple[int, float]:
    asset = db.query(AssetRegistry).filter(
        AssetRegistry.resource_identifier == resource_identifier
    ).first()
    
    if asset:
        return asset.sensitivity_tier, asset.d_score
    
    # Fallback to Tier 3 (Internal)
    return 3, TIER_SCORE_MAP[3]
```

#### Frontend Implementation
*   `frontend/app/assets/page.tsx`: Table listing all assets, tier badges (Red for Tier 1, Orange for Tier 2, Blue for Tier 3, Green for Tier 4), filter dropdowns, and an "Add Asset" modal dialog.

---

### Module 2: Behavioral Baseline Engine (Sprint 2)

Maintains a 14-day rolling profile of normal per-user operations. Compares current event vectors against historical means to generate **Signal B** ($0.0 \le \text{Signal B} \le 1.0$) for M4.

#### Mathematical Deviation Formula ($Z$-Score)
For each observed feature $x$ (e.g., login hour, file count per day, session duration):
$$Z = \frac{|x - \mu|}{\sigma}$$
$$\text{Signal B} = \min\left(1.0, \frac{\max(Z_{\text{login}}, Z_{\text{files}}, Z_{\text{duration}})}{4.0}\right)$$
*Where $Z \ge 4.0$ maps directly to maximum deviation ($1.0$).*

#### Cold-Start Handling Strategy
If an employee has fewer than 14 days of logged historical events:
1. Return `cold_start = true`.
2. Compute $Z$-scores against dataset-level empirical priors (department-wide averages).
3. Scale confidence accordingly without breaking downstream risk scoring pipelines.

#### Files
*   `backend/app/api/v1/endpoints/baseline.py`
*   `backend/app/services/baseline_service.py`
*   `backend/app/models/baseline.py`
*   `backend/app/schemas/baseline_schema.py`
*   `backend/app/workers/baseline_recompute_worker.py` (APScheduler/cron job executing at 00:00 UTC daily)

#### API Endpoints Contract

##### 1. GET `/api/v1/baseline/{user_id}`
Returns active baseline parameters.
*   **Response (200 OK):**
    ```json
    {
      "user_id": 45,
      "avg_login_time": "08:32:00",
      "avg_file_access_count": 11.2,
      "avg_session_duration_min": 240.0,
      "stddev_login_time": 18.5,
      "stddev_file_access": 2.1,
      "window_start": "2026-08-27",
      "window_end": "2026-09-10"
    }
    ```

##### 2. POST `/api/v1/baseline/{user_id}/recompute`
Forces immediate statistical regeneration over the last 14 days of records in `normalized_events`.

##### 3. POST `/api/v1/baseline/{user_id}/reset`
Invoked when an employee switches departments or changes roles. Flushes baseline records and records action in the immutable audit log.
*   **Headers:** `Authorization: Bearer <token>` (Role: `manager` or `admin`)
*   **Request (`application/json`):**
    ```json
    {
      "reason": "Promoted to Finance Lead, role changed 2026-09-01"
    }
    ```
*   **Response (200 OK):**
    ```json
    {
      "status": "reset_successful",
      "user_id": 45,
      "reset_at": "2026-09-10T11:15:00Z"
    }
    ```
*   *Note:* Kashif must invoke `audit_service.write_audit()` within this handler:
    ```python
    write_audit(
        actor=current_user.email,
        action="reset_baseline",
        entity_type="user",
        entity_id=user_id,
        detail={"reason": payload.reason}
    )
    ```

##### 4. GET `/api/v1/baseline/{user_id}/deviation`
Evaluates an event or current state against the stored baseline and returns Signal B.
*   **Query Parameters:** `?event_id=88231` (optional; defaults to the user's latest event)
*   **Response (200 OK):**
    ```json
    {
      "signal_b": 0.85,
      "z_score_login_time": 3.1,
      "z_score_file_access": 4.4,
      "cold_start": false
    }
    ```

---

### Module 8: Departmental Risk Heatmap (Sprint 4)

Aggregates individual user risk scores (produced by Abdul Moueed in M4) across organizational units to provide executive threat visibility.

#### Aggregation Query
```sql
SELECT 
    d.name AS department,
    ROUND(AVG(r.raw_score_r)::numeric, 2) AS avg_risk_score,
    COUNT(DISTINCT u.id) AS total_users,
    COUNT(DISTINCT CASE WHEN r.raw_score_r >= 75 THEN u.id END) AS high_risk_users
FROM risk_scores r
JOIN users u ON r.user_id = u.id
JOIN departments d ON u.department_id = d.id
WHERE r.computed_at >= NOW() - INTERVAL '24 hours'
GROUP BY d.name;
```

#### Color Range Rules (Applied in Frontend UI)
*   $\text{Score} < 40$: **Green** (Low Risk)
*   $40 \le \text{Score} \le 74$: **Yellow** (Elevated Monitoring Required)
*   $\text{Score} \ge 75$: **Red** (Severe Department Threat Level)

#### Files
*   `backend/app/api/v1/endpoints/heatmap.py`
*   `backend/app/services/heatmap_service.py` (Implements TTL caching with 60s invalidation window)
*   `frontend/app/heatmap/page.tsx`
*   `frontend/components/charts/RiskHeatmapGrid.tsx`

#### API Endpoints Contract

##### 1. GET `/api/v1/heatmap/departments`
*   **Response (200 OK):**
    ```json
    [
      { "department": "Development", "avg_risk_score": 18.2, "status": "low" },
      { "department": "QA", "avg_risk_score": 22.0, "status": "low" },
      { "department": "HR", "avg_risk_score": 48.5, "status": "moderate" },
      { "department": "Finance", "avg_risk_score": 96.0, "status": "critical" }
    ]
    ```

##### 2. GET `/api/v1/heatmap/departments/{department}/trend`
Fetches historical average risk for a department over time for trend plotting.
*   **Query Parameters:** `?from=2026-08-01&to=2026-09-10`
*   **Response (200 OK):**
    ```json
    [
      { "date": "2026-09-01", "avg_risk_score": 24.1 },
      { "date": "2026-09-02", "avg_risk_score": 28.5 },
      { "date": "2026-09-10", "avg_risk_score": 96.0 }
    ]
    ```

##### 3. GET `/api/v1/heatmap/refresh`
Invalidates cached metrics and returns fresh query computations.

---

### Module 9: Campus Secure Cloud Storage — Electron Agent (Sprint 5)

Kashif owns the client-side desktop agent that quietly monitors local file systems and streams modified or downloaded departmental assets into the secure cloud backend vault.

#### Agent Architecture
1.  **Consent Dialog (`electron-agent/main.js`):** On initial launch, displays an explicit corporate monitoring consent dialogue. Stores acceptance in local app settings; aborts process if rejected.
2.  **File System Watcher (`electron-agent/watcher.js`):** Initializes `chokidar` watchers targeting designated directory paths:
    *   `~/Downloads`
    *   `~/Desktop`
    *   `~/SharedDept`
    *   Debounces rapid file write events (500ms delay) to avoid uploading partial downloads.
3.  **Multipart Dispatcher (`electron-agent/uploader.js`):** Posts detected file additions and changes via multipart form data to `/api/v1/storage/backup`. Includes employee identifier, department name, and timestamp.

#### Key Files & Code Implementations

##### `electron-agent/package.json`
```json
{
  "name": "bti-storage-agent",
  "version": "1.0.0",
  "main": "main.js",
  "scripts": {
    "start": "electron ."
  },
  "dependencies": {
    "axios": "^1.6.8",
    "chokidar": "^3.6.0",
    "form-data": "^4.0.0"
  },
  "devDependencies": {
    "electron": "^29.1.0"
  }
}
```

##### `electron-agent/watcher.js`
```javascript
const chokidar = require('chokidar');
const path = require('path');
const os = require('os');
const { uploadFile } = require('./uploader');

const WATCH_DIRS = [
  path.join(os.homedir(), 'Downloads'),
  path.join(os.homedir(), 'Desktop'),
  path.join(os.homedir(), 'SharedDept')
];

function initWatcher(employeeInfo) {
  const watcher = chokidar.watch(WATCH_DIRS, {
    ignored: /(^|[\/\\])\../, // ignore dotfiles
    persistent: true,
    awaitWriteFinish: {
      stabilityThreshold: 1500,
      pollInterval: 100
    }
  });

  watcher.on('add', filePath => {
    uploadFile(filePath, employeeInfo, 'file_created');
  });

  watcher.on('change', filePath => {
    uploadFile(filePath, employeeInfo, 'file_modified');
  });
}

module.exports = { initWatcher };
```

##### `electron-agent/uploader.js`
```javascript
const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

async function uploadFile(filePath, employeeInfo, actionType) {
  try {
    const form = new FormData();
    form.append('file', fs.createReadStream(filePath));
    form.append('employee_name', employeeInfo.name);
    form.append('department', employeeInfo.department);
    form.append('detected_at', new Date().toISOString());
    form.append('action_type', actionType);

    const res = await axios.post('http://localhost:8000/api/v1/storage/backup', form, {
      headers: form.getHeaders(),
      maxContentLength: Infinity,
      maxBodyLength: Infinity
    });
  } catch (err) {
    console.error(`Failed to upload ${filePath}:`, err.message);
  }
}

module.exports = { uploadFile };
```

---

## 5. End-to-End Pipeline Integration Map

This diagram highlights Kashif's components within the broader execution pipeline:

```
[External Sources: VPN / Git / Drive / Jira / Slack / CERT CSV]
                       │
                       ▼
           [POST /api/v1/ingestion/logs/*]  <--- (Kashif)
                       │
       ┌───────────────┴───────────────┐
       ▼                               ▼
 [raw_events (DB)]            [RabbitMQ Exchange: log_events]
                                       │
                                       ▼
                         [log_consumer.py]  <--- (Kashif)
                                       │
                                       ▼
                       [ingestion_service.normalize_event()]
                                       │
                                       ▼
                     [asset_service.enrich_event_with_tier()]  <--- (Kashif: Signal D)
                                       │
                                       ▼
                            [normalized_events (DB)]
                                       │
         ┌─────────────────────────────┼─────────────────────────────┐
         ▼                             ▼                             ▼
   [M3: ML Anomaly]            [M2: Baseline Dev]            [M4: Context Engine]
(Abdul Moueed: Signal A)      (Kashif: Signal B)            (Abdul Moueed: Signal C)
         │                             │                             │
         └─────────────────────────────┼─────────────────────────────┘
                                       ▼
                             [M4: Risk Fusion Core]
                              $R = \alpha A + \beta B + \gamma C + \delta D$
                                       │
                                       ▼
                               [risk_scores (DB)]
                                       │
                        ┌──────────────┴──────────────┐
                        ▼                             ▼
                [M6: Smart Alert Hub]        [M8: Heatmap Aggregator]
                  (Hamza: Smtp/Slack)           (Kashif: /heatmap)
```

---

## 6. Step-by-Step Task Checklist for Kashif (Sprint by Sprint)

### Sprint 1: Core Auth, Ingestion (M1), & Asset Intelligence (M1.1)

- [ ] **Step 1.1:** Scaffold monorepo skeleton matching Section 1. Set up `requirements.txt` and `docker-compose.yml` (Postgres 15 with TimescaleDB and RabbitMQ 3).
- [ ] **Step 1.2:** Initialize Alembic. Create and run migration for `departments`, `users`, `raw_events`, and `asset_registry`.
- [ ] **Step 1.3:** Implement JWT creation, verification, and role dependencies (`analyst`, `manager`, `team_lead`, `hod`, `admin`) in `backend/app/core/security.py`.
- [ ] **Step 1.4:** Create Auth endpoints (`/login`, `/refresh`, `/me`) in `backend/app/api/v1/endpoints/auth.py`.
- [ ] **Step 1.5:** Configure RabbitMQ connection helpers in `backend/app/core/rabbitmq.py` (exchange: `log_events`, durable topic).
- [ ] **Step 1.6:** Implement webhook ingress routes in `ingestion.py` for VPN, GitLab, GDrive, Jira, and Slack. Write raw payloads directly to `raw_events` and dispatch to RabbitMQ.
- [ ] **Step 1.7:** Build `backend/app/workers/log_consumer.py` to dequeue raw messages, validate them against `schemas/event_schema.py`, and invoke normalization logic.
- [ ] **Step 1.8:** Create `asset_service.py` with hardcoded `TIER_SCORE_MAP`. Implement `enrich_event_with_tier()` to resolve $D$-score and asset tier (defaulting to Tier 3 on miss).
- [ ] **Step 1.9:** Convert `normalized_events` to a TimescaleDB hypertable partitioned by 7 days.
- [ ] **Step 1.10:** Build `backend/app/services/connectors/cert_dataset_loader.py` to parse CERT v4.2 CSV archives into `normalized_events`.
- [ ] **Step 1.11:** Build multipart `/ingestion/upload` CSV/JSON endpoint with row-by-row validation and partial-failure logging.
- [ ] **Step 1.12:** Build CRUD routes in `assets.py` and write `data/synthetic_asset_simulator.py`.
- [ ] **Step 1.13:** Build frontend screens: `settings/connectors/page.tsx` (connector health and upload UI) and `assets/page.tsx` (asset tier management).
- [ ] **Step 1.14:** Write unit tests in `test_auth.py`, `test_ingestion.py`, and `test_assets.py`.

---

### Sprint 2: Behavioral Baseline Engine (M2)

- [ ] **Step 2.1:** Create Alembic migration for `user_baselines` with unique constraint on `user_id`.
- [ ] **Step 2.2:** Implement `compute_baseline()` in `baseline_service.py` calculating mean and standard deviation for login hour, file count, and session duration using SQL windowing over a 14-day history.
- [ ] **Step 2.3:** Implement `compute_deviation()` computing individual feature $Z$-scores and standardizing composite deviation into **Signal B** ($0.0 \le \text{Signal B} \le 1.0$).
- [ ] **Step 2.4:** Build cold-start fallback logic for accounts with fewer than 14 days of logged activity.
- [ ] **Step 2.5:** Implement `/api/v1/baseline/{user_id}` and `/api/v1/baseline/{user_id}/deviation`.
- [ ] **Step 2.6:** Implement `/api/v1/baseline/{user_id}/reset`, ensuring every manual reset invokes Hamza's `audit_service.write_audit()`.
- [ ] **Step 2.7:** Schedule `backend/app/workers/baseline_recompute_worker.py` to run nightly at 00:00 UTC via APScheduler.
- [ ] **Step 2.8:** Write test suite in `test_baseline.py` verifying $Z$-score math, cold-start boundaries, and audit logging calls.

---

### Sprint 4: Departmental Risk Heatmap (M8)

- [ ] **Step 4.1:** Write the departmental risk aggregation query joining `departments`, `users`, and `risk_scores` across a 24-hour window.
- [ ] **Step 4.2:** Build `heatmap_service.py` with in-memory or Redis caching using a 60-second TTL.
- [ ] **Step 4.3:** Implement `/api/v1/heatmap/departments`, `/api/v1/heatmap/departments/{department}/trend`, and `/api/v1/heatmap/refresh`.
- [ ] **Step 4.4:** Build frontend page `frontend/app/heatmap/page.tsx` and chart component `RiskHeatmapGrid.tsx` using Recharts, mapping values to Green ($<40$), Yellow ($40\text{–}74$), and Red ($\ge 75$).
- [ ] **Step 4.5:** Write integration tests in `test_heatmap.py`.

---

### Sprint 5: Electron Secure Storage Agent (M9 Desktop Watcher)

- [ ] **Step 5.1:** Set up `electron-agent/` project directory with `package.json`, installing `electron`, `chokidar`, `form-data`, and `axios`.
- [ ] **Step 5.2:** Implement `main.js` with an install-time user consent dialog explaining file monitoring scope.
- [ ] **Step 5.3:** Build `watcher.js` configuring Chokidar on `~/Downloads`, `~/Desktop`, and `~/SharedDept` with write-finish debounce timers.
- [ ] **Step 5.4:** Implement `uploader.js` streaming local file buffers via multipart HTTP POST to `/api/v1/storage/backup`.
- [ ] **Step 5.5:** Coordinate end-to-end testing with Hamza Irshad: confirm that a file added to a watched directory uploads to S3 and creates an entry in `storage_backup_log`.

---

## 7. Definition of Done (DoD) Checklist for Kashif

Before handing off any module or submitting a PR, Kashif must verify:

1. [ ] **Contract Compliance:** Every documented endpoint returns the exact JSON schemas and status codes specified in this document.
2. [ ] **Database Integrity:** Migrations apply cleanly downstream with `alembic upgrade head` and downgrade with `alembic downgrade -1`. TimescaleDB hypertables are verified with `SELECT * FROM timescaledb_information.hypertables;`.
3. [ ] **Audit Interception:** All baseline resets trigger an immutable record in `audit_log` via `audit_service.write_audit()`.
4. [ ] **Decoupling:** No webhooks write directly to downstream ML services; all flow cleanly through `raw_events` and RabbitMQ.
5. [ ] **Test Coverage:** All Pytest suites in `tests/` pass with zero failures.
6. [ ] **UI Integration:** Frontend components consume live API endpoints without relying on mock data.