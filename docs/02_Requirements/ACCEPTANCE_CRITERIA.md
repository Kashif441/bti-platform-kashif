# BTI Platform - Acceptance Criteria

Given/When/Then criteria for a representative set of functional requirements from
[`FUNCTIONAL_REQUIREMENTS.md`](FUNCTIONAL_REQUIREMENTS.md). Each is written to be
directly testable against the running stack (`docker compose up --build`, per
`SETUP.md`).

## AC for FR-001 - Agent event ingestion

**Given** an Electron Agent holding a valid, unrevoked agent token
**When** it sends `POST /api/v1/ingestion/events` with a well-formed payload of the 13
CERT features
**Then** the backend responds `202 Accepted` with an `event_id`, the event appears in
`normalized_events`, and a matching row is published to the RabbitMQ `raw_events` queue.

**Given** the same event is sent twice with the same `event_id`
**When** the second request is processed
**Then** the response returns the existing `event_id` and no second row is created.

## AC for FR-004 - CERT dataset bulk import

**Given** an admin calls `POST /ingestion/cert-dataset/import` with a valid CERT v4.2
CSV
**When** the import completes
**Then** rows are inserted in batches of 500 into `normalized_events`, and the response
reports the total row count imported.

## AC for FR-028 - Risk score fusion

**Given** Signal A = 0.6, Signal B = 0.4, Signal C = 0.2, Signal D = 0.75 for a user
**When** the risk engine computes the composite score
**Then** `R_raw = 0.40(0.6) + 0.35(0.4) + 0.15(0.2) + 0.10(0.75) = 0.24 + 0.14 + 0.03 +
0.075 = 0.485`, and `R = sigmoid(0.485)`, classified MEDIUM if `R` falls in [0.30, 0.60).

## AC for FR-029 / NFR-019 - Risk weight tuning and its persistence gap

**Given** an admin calls `PUT /risk/weights` with weights summing to 1.0
**When** the next event is scored
**Then** the new weights are used.

**Given** the backend container is restarted after weights were tuned
**When** the next event is scored
**Then** the weights revert to the hardcoded defaults (0.40/0.35/0.15/0.10) - this is
the documented current behavior, not a bug to "pass"; a future fix would persist weights
to a DB config table.

## AC for FR-046 - Alert acknowledgement stops SLA escalation

**Given** a HIGH alert exists and is unacknowledged
**When** an analyst calls `PUT /alerts/{id}/acknowledge` before the SLA window elapses
**Then** the alert's status changes to acknowledged and the 60-second scheduler loop no
longer escalates it.

**Given** the same alert is left unacknowledged past the SLA window
**When** the scheduler's next 60-second tick runs
**Then** the alert is auto-escalated and re-dispatched via email/Slack.

## AC for FR-051/FR-053 - Audit immutability

**Given** any pipeline decision, analyst action, or admin action occurs
**When** the corresponding code path executes
**Then** a new row is INSERTed into `audit_logs` with a non-null SHA-256 hash, and no
existing audit row is ever modified or deleted by any code path in the system.

## AC for FR-065 - TOTP-gated vault access

**Given** an employee with TOTP enrolled attempts to open `/storage`
**When** they submit a correct 6-digit TOTP code
**Then** a 10-minute vault session is created, an email notification is sent, and
`VAULT_OPENED` is written to the audit trail.

**Given** the same employee submits 3 consecutive incorrect codes
**When** the 3rd failure is recorded
**Then** the vault locks for 15 minutes and the admin is notified.

## AC for FR-072 - Invite-and-approve account activation

**Given** an IT Head creates a new user invite
**When** the invited user sets a password meeting the complexity rule (BR-11)
**Then** `account_status` becomes `pending_approval`, and the user **cannot** log in
until an Admin explicitly calls `POST /auth/approve-user`.

**Given** an Admin instead calls `POST /auth/reject-user`
**When** the rejection is processed
**Then** `account_status` resets to `pending_invite`, and the user can be re-invited.

## AC for FR-075 - Auto-suspension on sustained CRITICAL risk

**Given** a user has an open CRITICAL incident that has been open for the Phase 1 window
(BR-08, `AUTO_SUSPEND_ALERT_MINUTES`)
**When** the scheduler tick detects it
**Then** all IT Heads receive a "Suspend Now" email and `SUSPENSION_ALERT_SENT` is
logged exactly once (not re-sent on every subsequent tick, due to the Redis flag).

**Given** the incident remains open past the Phase 2 window (BR-08,
`AUTO_SUSPEND_MINUTES`)
**When** the next scheduler tick runs
**Then** `account_status` becomes `suspended` and `USER_AUTO_SUSPENDED_ALERT` is logged.

## AC for FR-079 - Incident PDF export (known-broken; regression target)

**Given** an analyst calls `POST /incidents/{id}/export`
**When** the endpoint executes
**Then**, at the current state of the codebase, it returns `500 Internal Server Error`
due to Bug B1 (`ImportError` on `_synthetic_fallback`). This acceptance criterion exists
to be re-run **after** B1 is fixed - until then, this AC is expected to fail, and a
passing result from this specific test actually indicates the environment is stale.

## AC for FR-048 - RBAC enforcement at the backend, not just the frontend

**Given** an employee's valid JWT
**When** it is used to call `GET /api/v1/incidents` or `GET /api/v1/alerts` directly
(bypassing the frontend entirely, e.g. via Swagger UI or `curl`)
**Then** the backend returns `403 Forbidden` for both - demonstrating that role
enforcement does not depend on the frontend hiding the UI.

**Given** the same employee JWT
**When** it is used to call `GET /api/v1/storage/browse`
**Then** the backend returns `200 OK`, since employees are authorized for their own
vault.

---

*Last updated: 2026-12-03*
