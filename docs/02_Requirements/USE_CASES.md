# BTI Platform - Use Cases

## UC-01 - End-to-End Event Scoring: Ingestion → Pipeline → Alert → Incident → Audit

**Actor:** Electron Agent (on behalf of a monitored employee)
**Preconditions:** Agent is provisioned with a valid HMAC-hashed token; backend,
RabbitMQ, worker, and scheduler containers are running.

**Main flow:**
1. The agent collects the 13 CERT features over the past hour and sends
   `POST /ingestion/events` with its agent token.
2. The backend validates the token (digest comparison against `agent_tokens`),
   persists the event to `normalized_events`/`raw_events`, writes a matching outbox row
   in the same transaction, and returns `202 Accepted` immediately.
3. The outbox publisher pushes the event onto the RabbitMQ `raw_events` queue.
4. `bti_worker` consumes the event and runs the pipeline: XGBoost + LSTM → Signal A,
   baseline deviation → Signal B, context rules → Signal C, asset tier lookup → Signal D.
5. The risk engine computes `R = sigmoid(0.40A + 0.35B + 0.15C + 0.10D)` and assigns a
   band.
6. SHAP explains the top contributing features; the MITRE mapper attaches technique IDs.
7. If the band is HIGH or CRITICAL, the alert dispatcher sends email + Slack (if
   configured) and creates a dashboard alert.
8. If the band is CRITICAL, an incident case is auto-created.
9. Every step writes an audit log entry.

**Alternate flows:**
- 2a. RabbitMQ is unreachable: the outbox row stays `pending`; the scheduler retries
  publish every 30 seconds until it succeeds - no event is lost.
- 1a. Duplicate `event_id`: ingestion returns the existing event record instead of
  creating a second one.
- 4a. User has <10 days of history: Signal A falls back to the XGBoost score alone
  (LSTM requires a 10-day sequence).

**Postconditions:** Event, anomaly scores, risk score, explanation, and (if applicable)
alert/incident/audit rows all exist and are queryable from the frontend.

---

## UC-02 - Analyst Acknowledges and Escalates an Alert

**Actor:** Analyst
**Preconditions:** A HIGH/CRITICAL alert exists and is unacknowledged.

**Main flow:**
1. Analyst opens `Alerts.jsx`, reviews severity, trigger reason, and dispatch status.
2. Analyst clicks Acknowledge → `PUT /alerts/{id}/acknowledge` → the SLA escalation
   timer for that alert stops; an audit entry is written.
3. Analyst reviews the linked SHAP explanation and decides the real severity is worse
   than scored.
4. Analyst clicks Escalate → `POST /alerts/escalate` → severity is promoted to CRITICAL
   and the alert is re-dispatched via email/Slack; an incident case is auto-created if
   one doesn't already exist.

**Alternate flow:**
- 2a. Analyst does not acknowledge within the SLA window (per Business Rule on alert
  escalation): the 60-second scheduler loop auto-escalates the alert and re-dispatches.

**Postconditions:** Alert state reflects acknowledgement/escalation; audit trail records
the analyst's action and the system's own escalation separately.

---

## UC-03 - Employee Accesses a TOTP-Gated Vault File

**Actor:** Employee
**Preconditions:** Employee has TOTP enrolled; a file exists in their vault.

**Main flow:**
1. Employee navigates to `/storage`.
2. Frontend shows `TotpModal` requesting a 6-digit code.
3. Employee submits the code → `POST /storage/vault-access` validates it against
   `totp_service.verify_totp_code()`.
4. On success, a 10-minute vault session is created in Redis; an email notification is
   sent to the employee and `VAULT_OPENED` is logged to the audit trail.
5. Employee browses/downloads files (`GET /storage/my-files`,
   `GET /storage/download/{path}`); each download logs `VAULT_FILE_DOWNLOADED`.
6. The vault session's Redis TTL refreshes on each call; it expires after 10 minutes of
   inactivity, requiring re-entry of a TOTP code.

**Alternate flow:**
- 3a. Employee enters 3 incorrect codes: the vault locks for 15 minutes and the admin is
  notified.
- 2a. Employee has not yet enrolled TOTP: redirected to `/setup-totp` first.

**Postconditions:** File access is both time-boxed and MFA-gated; every open/download is
individually auditable.

---

## UC-04 - IT Head Invites and Admin Approves a New User

**Actor:** IT Head, then Admin
**Preconditions:** IT Head is authenticated; SMTP is configured for invite delivery.

**Main flow:**
1. IT Head submits a new user's name, email, and role via `UserManagement.jsx` →
   `POST /users` (restricted to `it_head`/`admin`).
2. Backend generates a 24-hour `invite_token`, sets `account_status = pending_invite`,
   and emails the invite link.
3. The new user opens `/set-password?token=...`, sets a password meeting the complexity
   rule, and the account moves to `pending_approval`. Admins are notified.
4. Admin reviews the pending-approval list (`GET /users/pending-approval`) and approves
   → `POST /auth/approve-user` → `account_status = active`; confirmation email sent.

**Alternate flow:**
- 4a. Admin rejects instead: account resets to `pending_invite` (`POST
  /auth/reject-user`).
- 2a. Invite expires or is lost: IT Head/Admin resends it (`POST /auth/resend-invite`),
  regenerating the token.

**Postconditions:** The user can log in only after both the password-set step and the
explicit admin approval step have completed - a single compromised step cannot activate
an account.

---

## UC-05 - Auto-Suspension on Sustained CRITICAL Risk

**Actor:** System (scheduler), IT Head
**Preconditions:** A user has an open HIGH/CRITICAL incident.

**Main flow:**
1. The 60-second scheduler loop's auto-suspension worker finds the open incident's age.
2. At the alert cutoff (per Business Rule - IT Head notification window), it emails all
   IT Heads a "Suspend Now" link and logs `SUSPENSION_ALERT_SENT`; a Redis flag prevents
   re-notifying.
3. `UserManagement.jsx` shows a live countdown panel for IT Head/Admin, turning red under
   2 minutes remaining, refreshing every 30 seconds.
4. If the IT Head does not act before the SLA cutoff (per Business Rule - hard suspend
   window), the worker sets `account_status = suspended` and logs
   `USER_AUTO_SUSPENDED_ALERT`.

**Alternate flow:**
- 3a. IT Head clicks "Suspend Now" before the SLA cutoff: `PUT /users/{id}/suspend` is
  called immediately, pre-empting the automatic suspension.

**Postconditions:** The user cannot log in while `suspended`; the suspension - automatic
or manual - is fully audited.

---

## UC-06 - Security-Question Challenge to Lift a Suspension

**Actor:** Suspended/suspicious user, IT Head
**Preconditions:** User's `account_status` is `suspended` or `suspicious`; the user
previously set 3 security questions.

**Main flow:**
1. User attempts login; backend returns `403 SECURITY_CHALLENGE:<status>` with no token.
2. Frontend redirects to `/security-challenge?email=...`.
3. User fetches their own question text (`GET /auth/security-questions`) and submits
   answers (`POST /auth/answer-security-questions`).
4. On a correct match against the bcrypt-hashed answers, `account_status` moves to
   `under_review` and the IT Head is notified.
5. IT Head reviews the `pending-reactivation` list and calls
   `POST /auth/reactivate-user` → `account_status = active`; confirmation email sent.

**Alternate flow:**
- 3a. Answers are incorrect: the user remains suspended/suspicious with no status
  change; no attempt counter is specified beyond what the login lockout rule already
  provides.

**Postconditions:** No user can self-reactivate without a human (IT Head) decision -
the security-question challenge only gets them to `under_review`, never directly to
`active`.

---

*Last updated: 2026-12-03*
