# BTI Platform — API Documentation

**Base URL:** `http://localhost:8000/api/v1`
**Authentication:** `Authorization: Bearer <JWT_token>` required on all protected endpoints
**API Version:** v1
**Content-Type:** `application/json`

For machine-readable testing, see `docs/BTI_API_Collection.postman.json`.

> **Note on schema depth:** Endpoint file names are verified from the codebase.
> Full request/response schemas marked [SCHEMA UNVERIFIED] need endpoint file inspection
> to confirm exact field names. Use the Postman collection for precise schemas.

---

## Authentication (`/auth`)

### POST `/auth/login`
- **Auth:** None
- **Purpose:** Authenticate with email and password
- **Request:** `{email: string, password: string}`
- **Response (no MFA):** `{access_token, refresh_token, token_type: "bearer"}`
- **Response (MFA enrolled):** `{requires_totp: true, temp_token}`

### POST `/auth/totp/verify`
- **Auth:** Temp token (from login response)
- **Purpose:** Complete login by verifying TOTP code
- **Request:** `{temp_token: string, totp_code: string}`
- **Response:** `{access_token, refresh_token, token_type: "bearer"}`

### POST `/auth/totp/setup`
- **Auth:** Bearer token
- **Purpose:** Enroll TOTP/MFA for the authenticated user
- **Response [SCHEMA UNVERIFIED]:** `{secret, qr_code_url}`

### POST `/auth/totp/reset`
- **Auth:** Bearer token
- **Purpose:** Reset TOTP enrollment (re-enroll)
- **Response [SCHEMA UNVERIFIED]:** `{message}`

### POST `/auth/refresh`
- **Auth:** Refresh token
- **Purpose:** Get a new access token
- **Request:** `{refresh_token: string}`
- **Response:** `{access_token, token_type: "bearer"}`

### POST `/auth/logout`
- **Auth:** Bearer token
- **Purpose:** Invalidate current session
- **Response:** `{message: "Logged out"}`

---

## Ingestion (`/ingestion`) — M1

### POST `/ingestion/events`
- **Auth:** Agent token (device-level, from `agent_tokens` table)
- **Purpose:** Receive hourly behavioral telemetry from Electron agent
- **Request [SCHEMA UNVERIFIED]:**
  ```json
  {
    "device_id": "string",
    "user_id": "int",
    "timestamp": "ISO8601",
    "login_count": 0,
    "after_hours_logins": 0,
    "logoff_count": 0,
    "file_ops_count": 0,
    "exe_file_count": 0,
    "http_count": 0,
    "unique_urls": 0,
    "device_events": 0,
    "emails_sent": 0,
    "emails_after_hours": 0,
    "avg_attachments": 0.0,
    "session_ratio": 0.0,
    "after_hrs_ratio": 0.0
  }
  ```
- **Response:** `{status: "queued", event_id}`
- **Side effect:** Publishes to RabbitMQ "raw_events" queue → triggers ML pipeline

### GET `/ingestion/events`
- **Auth:** analyst+
- **Purpose:** List ingested events
- **Response [SCHEMA UNVERIFIED]:** Paginated list of events

---

## Anomaly (`/anomaly`) — M3

### GET `/anomaly/scores`
- **Auth:** analyst+
- **Purpose:** Get ML anomaly scores for all users
- **Response [SCHEMA UNVERIFIED]:**
  ```json
  [{
    "user_id": 1,
    "xgb_score": 0.0,
    "lstm_score": 0.0,
    "fused_score": 0.0,
    "if_score": 0.0,
    "computed_at": "ISO8601"
  }]
  ```

### GET `/anomaly/scores/{user_id}`
- **Auth:** analyst+
- **Purpose:** Get anomaly scores for a specific user

---

## Risk (`/risk`) — M4

### GET `/risk/scores`
- **Auth:** analyst+
- **Purpose:** Get composite risk scores for all users
- **Response [SCHEMA UNVERIFIED]:**
  ```json
  [{
    "user_id": 1,
    "signal_a": 0.0,
    "signal_b": 0.0,
    "signal_c": 0.0,
    "signal_d": 0.0,
    "composite": 0.0,
    "band": "LOW|MEDIUM|HIGH|CRITICAL",
    "is_synthetic": false
  }]
  ```
- **⚠️ Bug B5:** May return `is_synthetic: true` with fabricated scores

### GET `/risk/scores/{user_id}`
- **Auth:** analyst+
- **Purpose:** Get risk score for a specific user

---

## Explain (`/explain`) — M5

### GET `/explain/{event_id}`
- **Auth:** analyst+
- **Purpose:** Get SHAP explanation for a specific event

### GET `/explain/user/{user_id}`
- **Auth:** analyst+
- **Purpose:** Get user-level aggregated SHAP explanation

---

## Hunt (`/hunt`) — M5.1

### POST `/hunt/query`
- **Auth:** analyst+
- **Purpose:** NLP threat hunting query
- **Request [SCHEMA UNVERIFIED]:** `{query: string}`

### GET `/hunt/results`
- **Auth:** analyst+
- **Purpose:** List past hunt query results

---

## Alerts (`/alerts`) — M6

### GET `/alerts`
- **Auth:** analyst+
- **Purpose:** List all alerts with pagination

### GET `/alerts/{id}`
- **Auth:** analyst+
- **Purpose:** Get alert detail

### POST `/alerts/{id}/acknowledge`
- **Auth:** analyst+
- **Purpose:** Acknowledge an alert (stops SLA escalation timer)

### POST `/alerts/{id}/escalate`
- **Auth:** analyst+
- **Purpose:** Manually escalate an alert

---

## Incidents (`/incidents`)

### GET `/incidents`
- **Auth:** analyst+
- **Purpose:** List SOC incident cases

### POST `/incidents`
- **Auth:** analyst+
- **Purpose:** Create incident case manually

### GET `/incidents/{id}`
- **Auth:** analyst+
- **Purpose:** Get incident detail including MITRE TTPs

### PATCH `/incidents/{id}`
- **Auth:** analyst+
- **Purpose:** Update incident status (open → investigating → resolved → closed)

### POST `/incidents/{id}/export`
- **Auth:** analyst+
- **Purpose:** Export incident as PDF
- **⚠️ Bug B1:** Currently broken — `ImportError` on `_synthetic_fallback`

---

## Audit (`/audit`) — M7

### GET `/audit/logs`
- **Auth:** manager+
- **Purpose:** List immutable audit log entries (paginated)

### GET `/audit/logs/{id}`
- **Auth:** manager+
- **Purpose:** Get a specific audit log entry

---

## Heatmap (`/heatmap`) — M8

### GET `/heatmap`
- **Auth:** team_lead+
- **Purpose:** Get department-level risk heatmap data for all departments

---

## Storage (`/storage`) — M9

### POST `/storage/upload`
- **Auth:** all roles
- **Purpose:** Upload file to MinIO evidence vault

### GET `/storage/files`
- **Auth:** all roles
- **Purpose:** List authenticated user's uploaded files

### GET `/storage/download/{key}`
- **Auth:** all roles
- **Purpose:** Get presigned download URL
- **⚠️ Bug B4:** Returns `localhost:9000` URL — only works in local dev

### DELETE `/storage/{key}`
- **Auth:** all roles
- **Purpose:** Delete a file from the vault

---

## Assets (`/assets`)

### GET `/assets`
- **Auth:** manager+
- **Purpose:** List Crown Jewel assets with tier information

### POST `/assets`
- **Auth:** manager+
- **Purpose:** Register a new asset
- **Request [SCHEMA UNVERIFIED]:** `{asset_name, tier, department_id, description}`

### PUT `/assets/{id}`
- **Auth:** manager+
- **Purpose:** Update asset tier or metadata

### DELETE `/assets/{id}`
- **Auth:** manager+
- **Purpose:** Remove an asset from the registry

---

## Baseline (`/baseline`) — M2

### GET `/baseline/{user_id}`
- **Auth:** analyst+
- **Purpose:** Get the 14-day rolling behavioral baseline for a user

### POST `/baseline/recompute`
- **Auth:** admin
- **Purpose:** Trigger manual baseline recompute for all users

---

## Users (`/users`)

### GET `/users`
- **Auth:** analyst+
- **Purpose:** List all users

### GET `/users/{id}`
- **Auth:** analyst+
- **Purpose:** Get user profile

### PUT `/users/{id}`
- **Auth:** admin
- **Purpose:** Update user details or role

### DELETE `/users/{id}`
- **Auth:** admin
- **Purpose:** Delete user account

---

## Connectors (`/connectors`)

Supported connector types: `slack`, `jira`, `gdrive`, `vpn`, `gmail`, `gitlab`

### GET `/connectors`
- **Auth:** manager+
- **Purpose:** List configured third-party connector integrations

### POST `/connectors`
- **Auth:** manager+
- **Purpose:** Add a new connector configuration

### PUT `/connectors/{id}`
- **Auth:** manager+
- **Purpose:** Update connector credentials or settings

### DELETE `/connectors/{id}`
- **Auth:** manager+
- **Purpose:** Remove a connector

---

## Reports, Retrain, Agent — [SCHEMA UNVERIFIED]

> These endpoint files are verified to exist. Full schemas require file inspection.

| Prefix | File | Note |
|--------|------|------|
| `/reports` | `reports.py` | Report generation endpoint(s) |
| `/retrain` | `retrain.py` | ML model retraining trigger |
| `/agent` | `agent.py` | Electron agent management |
| `/usb` | `usb.py` | USB activity event endpoint(s) |

---

## Error Response Format

Standard error responses follow FastAPI defaults:
```json
{
  "detail": "Error message string"
}
```

Common HTTP status codes:
- `200` — Success
- `201` — Created
- `202` — Accepted (async processing queued)
- `400` — Bad Request (validation error)
- `401` — Unauthorized (missing/invalid token)
- `403` — Forbidden (insufficient role)
- `404` — Not Found
- `422` — Unprocessable Entity (Pydantic validation failure)
- `500` — Internal Server Error

---

*Last updated: 2026-11-16 | Approved by: Abdul Moueed*
