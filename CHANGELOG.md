# BTI Platform — Security Improvements Changelog

> Implemented: 2026-10-10  
> Based on supervisor meeting: 08/10/2026

---

## 1. Role Rename: `hod` → `it_head`

**Files changed:**
- `backend/app/models/user.py` — renamed `hod` to `it_head` in `UserRole` enum
- `backend/alembic/versions/016_security_improvements.py` — adds `it_head` to DB enum, migrates existing `hod` users
- `frontend/src/utils/auth.js` — updated `ROLES`, `ROLE_HIERARCHY`, `getRoleLabel`, `getRoleColor`
- `frontend/src/App.jsx` — replaced all `hod` references in route role lists
- `frontend/src/pages/manage/UserManagement.jsx` — updated `ROLES` array

---

## 2. User Model — New Fields

**File:** `backend/app/models/user.py`

New fields added to `User`:

| Field | Type | Purpose |
|-------|------|---------|
| `account_status` | `AccountStatus` enum | Lifecycle state (see enum below) |
| `invite_token` | `String(128)` | Secure random invite token |
| `invite_token_expiry` | `DateTime` | Token expiry (24h) |
| `totp_secret` | `String(64)` | Google Authenticator secret |
| `totp_enabled` | `Boolean` | Whether TOTP is confirmed active |
| `security_question_1/2/3` | `String(256)` | Security question text |
| `security_answer_hash_1/2/3` | `String(128)` | bcrypt-hashed answers |
| `security_questions_set` | `Boolean` | Whether user has set their questions |
| `last_heartbeat` | `DateTime` | Last agent heartbeat timestamp |
| `login_fail_count` | `Integer` | Failed login attempts counter |
| `login_locked_until` | `DateTime` | Account lockout expiry |

New `AccountStatus` enum:
- `pending_invite` — invite sent, user hasn't set password yet
- `pending_approval` — password set, awaiting admin approval
- `active` — fully active account
- `suspended` — manually or auto-suspended
- `under_review` — passed security challenge, awaiting IT Head reactivation
- `suspicious` — heartbeat stopped, force-logged out

**Migration:** `backend/alembic/versions/016_security_improvements.py`

---

## 3. Invite + Approval Flow

**IT Head creates user → user sets password → Admin approves**

### Backend changes:

**`backend/app/api/v1/endpoints/users.py`**
- `POST /users` — restricted to `it_head` + `admin` only; removed password field; generates `invite_token`; sends invite email via SMTP; sets `account_status = pending_invite`
- `GET /users/pending-approval` — admin-only; lists `pending_approval` + `under_review` accounts
- `PUT /users/{id}/suspend` — updated to use `account_status = suspended`
- `PUT /users/{id}/reinstate` — updated to use `account_status = active`

**`backend/app/api/v1/endpoints/auth.py`** — new endpoints:

| Endpoint | Access | Description |
|----------|--------|-------------|
| `POST /auth/set-password` | Public | Validates invite token, sets password, moves to `pending_approval`, notifies admins |
| `POST /auth/approve-user` | Admin | Approves account → `active`, sends confirmation email |
| `POST /auth/reject-user` | Admin | Rejects account → resets to `pending_invite` |
| `POST /auth/resend-invite` | IT Head / Admin | Regenerates token, resends invite email |

### Frontend changes:

- `frontend/src/pages/SetPassword.jsx` *(new)* — public page at `/set-password?token=xxx`
- `frontend/src/pages/manage/UserManagement.jsx` — removed password field; added "Send Invite" button; added pending approvals panel with Approve/Reject actions; added "Resend Invite" button for `pending_invite` users

---

## 4. Login Security

**`backend/app/api/v1/endpoints/auth.py`** — updated `POST /auth/login`:

- Checks `account_status` before issuing JWT
- `suspended` or `suspicious` → returns `403 SECURITY_CHALLENGE:<status>` (no token)
- `pending_invite` → "check your email" message
- `pending_approval` → "awaiting admin approval" message
- `under_review` → "under review by IT Head" message
- **Login lockout**: 5 failed attempts → 15-minute lockout (tracked per user in DB)

**`frontend/src/pages/Login.jsx`** — detects `SECURITY_CHALLENGE:` in 403 response → redirects to `/security-challenge?email=...`

---

## 5. TOTP Vault Protection (Google Authenticator)

**`backend/app/services/totp_service.py`** *(new)*
- `generate_totp_secret()` — pyotp `random_base32()`
- `get_totp_uri()` — provisioning URI for QR code
- `verify_totp_code()` — validates 6-digit code (30s window ±1)

**`backend/app/api/v1/endpoints/auth.py`** — new endpoints:

| Endpoint | Description |
|----------|-------------|
| `POST /auth/setup-totp` | Generates secret, returns QR URI |
| `POST /auth/confirm-totp` | Confirms setup with first code, enables TOTP |
| `POST /auth/verify-totp` | Validates code before vault access; issues 10-min vault session in Redis; tracks failed attempts; locks vault after 3 failures (15 min); notifies admin on lockout |

**`backend/app/api/v1/endpoints/storage.py`**:
- `POST /storage/vault-access` *(new)* — requires active vault TOTP session; sends email notification to employee; logs `VAULT_OPENED` to AuditLog
- `GET /storage/my-files` — TOTP-gated for employees
- `GET /storage/download/{path}` — TOTP-gated for employees; logs `VAULT_FILE_DOWNLOADED`
- Vault TOTP session auto-locks after 10 min inactivity (Redis TTL refreshed on each call)

**Frontend:**
- `frontend/src/pages/TotpSetup.jsx` *(new)* — `/setup-totp` page; generates QR code using `qrcode` package; confirm code to activate
- `frontend/src/pages/Storage.jsx` — `TotpModal` component added; shown before vault content for employees; redirects to `/setup-totp` if TOTP not yet configured

**New dependency:** `pyotp==2.9.0` (backend), `qrcode@^1.5.4` (frontend)

---

## 6. Security Questions + Suspension Challenge

**`backend/app/api/v1/endpoints/auth.py`** — new endpoints:

| Endpoint | Access | Description |
|----------|--------|-------------|
| `POST /auth/set-security-questions` | Authenticated | Sets 3 questions + bcrypt-hashed answers |
| `GET /auth/security-questions` | Public | Returns question text (not answers) for suspended user |
| `POST /auth/answer-security-questions` | Public | Validates answers; on pass → `under_review`; notifies IT Head |

**Frontend:**
- `frontend/src/pages/SecurityChallenge.jsx` *(new)* — public page at `/security-challenge`; loads questions by email; submits answers; shows under-review confirmation

---

## 7. Auto-Suspension: 10-Minute IT Head Window

**`backend/app/services/auto_suspension_worker.py`** — rewritten:
- **Phase 1** (alert cutoff = `AUTO_SUSPEND_ALERT_MINUTES` = 10 min): sends email to all IT Heads with "Suspend Now" link; logs `SUSPENSION_ALERT_SENT` to AuditLog; stores alert flag in Redis to avoid re-notifying
- **Phase 2** (SLA cutoff = `AUTO_SUSPEND_MINUTES` = 30 min): auto-suspends user, sets `account_status = suspended`, logs `USER_AUTO_SUSPENDED_ALERT`

**`backend/app/core/config.py`** — new config vars:
- `AUTO_SUSPEND_ALERT_MINUTES = 10` — IT Head notification window
- `VAULT_TOTP_FAIL_LIMIT = 3` — TOTP failures before vault lock
- `VAULT_LOCK_MINUTES = 15` — vault lock duration
- `FRONTEND_URL = "http://localhost:5173"` — used in email links

---

## 8. Heartbeat Monitoring

**`backend/app/services/heartbeat_monitor.py`** *(new)*:
- Called every 60s by the scheduler
- **Stage 1** (grace = `HEARTBEAT_GRACE_MINUTES` = 30 min): sends alert email to IT Head + Admin; logs `HEARTBEAT_MISSED`; sets Redis flag to avoid repeat alerts
- **Stage 2** (force = `HEARTBEAT_FORCE_LOGOUT_MINUTES` = 60 min): sets `account_status = suspicious`; blacklists JWT in Redis (30 min); logs `USER_FORCE_LOGOUT_HEARTBEAT`
- `update_heartbeat(user_id)` — called on every ingestion event to refresh `last_heartbeat`

**`backend/app/workers/alert_escalation_worker.py`** — added `check_heartbeats()` call in the 60s loop

---

## 9. Email Service

**`backend/app/services/email_service.py`** *(new)* — centralised SMTP sender:

| Function | Trigger |
|----------|---------|
| `send_invite_email` | IT Head creates user |
| `send_approval_notification_to_admin` | User sets password |
| `send_account_approved_email` | Admin approves account |
| `send_vault_access_notification` | Employee opens vault |
| `send_suspension_alert_to_it_head` | HIGH/CRITICAL alert (10-min window) |
| `send_reactivation_request_to_it_head` | User passes security challenge |
| `send_heartbeat_alert` | Agent heartbeat stops |

All emails are no-ops if `SMTP_USER` / `SMTP_PASSWORD` are not set in `.env`.

---

## 10. Electron Agent — System Tray

**`electron-agent/main.js`**:
- Added `Tray` and `Menu` imports
- Created `createTray()` — sets up system tray icon with context menu (Show Window / Quit Agent)
- Overrode `mainWindow.on('close')` — minimizes to tray instead of quitting
- Real quit only available via tray context menu "Quit Agent" (sets `app.isQuiting = true`)
- Monitoring continues silently after user closes the window

---

---

## 11. Security Questions Onboarding (First Login)

**`frontend/src/pages/SetSecurityQuestions.jsx`** *(new)*
- Shows after first login if `security_questions_set === false`
- Employee picks 3 different questions from a preset list and provides answers
- Calls `POST /auth/set-security-questions` on submit
- On success updates localStorage and redirects to dashboard/storage

**`frontend/src/pages/Login.jsx`** — updated:
- Stores `totp_enabled` and `security_questions_set` from login response in localStorage
- If `security_questions_set === false` → redirects to `/setup-security-questions` instead of dashboard

**`frontend/src/App.jsx`** — added route `/setup-security-questions`

---

## 12. IT Head Suspension Countdown Panel

**`backend/app/api/v1/endpoints/users.py`** — new endpoint:
- `GET /users/pending-suspension` (IT Head + Admin) — returns users with open HIGH/CRITICAL incidents, `incident_age_minutes`, and `auto_suspend_in_minutes` remaining before auto-suspension

**`frontend/src/pages/manage/UserManagement.jsx`** — new panel:
- Shows for IT Head + Admin when there are active HIGH/CRITICAL alerts
- Live countdown timer per user (ticks every second, turns red under 2 minutes)
- "Suspend Now" button calls `PUT /users/{id}/suspend` immediately
- Panel auto-refreshes every 30 seconds

---

## 13. IT Head Reactivation Panel

**`backend/app/api/v1/endpoints/auth.py`** — new endpoint:
- `POST /auth/reactivate-user` (IT Head + Admin) — moves `under_review` user back to `active`, sends confirmation email, logs to AuditLog

**`backend/app/api/v1/endpoints/users.py`** — new endpoint:
- `GET /users/pending-reactivation` (IT Head + Admin) — lists all `under_review` accounts

**`frontend/src/pages/manage/UserManagement.jsx`** — new panel:
- Shows for IT Head + Admin when there are `under_review` accounts
- Lists users who passed the security challenge
- "Reactivate" button calls `POST /auth/reactivate-user`

---

## Deployment Notes

Set these in your `.env` file:

```env
FRONTEND_URL=https://yourdomain.com
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@gmail.com
SMTP_PASSWORD=your_app_password
AUTO_SUSPEND_ALERT_MINUTES=10
HEARTBEAT_GRACE_MINUTES=30
HEARTBEAT_FORCE_LOGOUT_MINUTES=60
VAULT_TOTP_FAIL_LIMIT=3
VAULT_LOCK_MINUTES=15
```

Run migration after deploying:
```bash
docker exec bti_backend alembic upgrade head
```

Install new frontend dependency:
```bash
cd frontend && npm install
```

---

---

## 14. Validation Rules + Field Format

**Supervisor requirement:** strict input validation on all API request bodies (Pydantic Field constraints).

### `backend/app/api/v1/endpoints/auth.py` — schema updates:

| Schema | New Constraints |
|--------|----------------|
| `SetPasswordRequest` | `token` min_length=1; `password` min 8, max 128, must contain uppercase, lowercase, digit, special char (validated with `field_validator`) |
| `ApproveUserRequest` | `user_id` > 0 |
| `RejectUserRequest` | `user_id` > 0; `reason` max 500 chars |
| `ResendInviteRequest` | `user_id` > 0 |
| `VerifyTotpRequest` | `code` exactly 6 digits (regex pattern `^\d{6}$`) |
| `SetSecurityQuestionsRequest` | questions min 10 max 256 chars; answers min 2 max 128 chars |
| `AnswerSecurityQuestionsRequest` | `email` validated as `EmailStr`; answers max 128 chars |

### `backend/app/api/v1/endpoints/users.py` — schema updates:

| Schema | New Constraints |
|--------|----------------|
| `UserCreate` | `full_name` min 2 max 100; `email` validated as `EmailStr`; `role` validated against allowed set; `department_id` > 0 if provided |
| `SuspendRequest` | `reason` min 10 max 500 chars |

**FastAPI automatically returns HTTP 422 Unprocessable Entity with field-level error messages when validation fails.**

---

## 15. Output Generate — PDF & CSV Reports

**Supervisor requirement:** generate output reports from the platform data.

**`backend/app/api/v1/endpoints/reports.py`** *(new)*:

| Endpoint | Access | Output | Description |
|----------|--------|--------|-------------|
| `GET /reports/incidents/pdf?days=30` | Manager+ | PDF | All incidents in selected window |
| `GET /reports/alerts/pdf?days=7` | Manager+ | PDF | All dispatched alerts |
| `GET /reports/risk-summary/pdf` | Manager+ | PDF | Open HIGH/CRITICAL alerts grouped by user |
| `GET /reports/audit/csv?days=30` | Manager+ | CSV | Full audit trail for compliance/forensics |

PDFs use **ReportLab** (already in requirements) with BTI branding (indigo header, alternating rows).  
CSV uses Python's built-in `csv` module streamed directly to the HTTP response.

**`backend/app/api/v1/router.py`** — added `/reports` prefix route.

**`frontend/src/pages/Reports.jsx`** *(new)*:
- Accessible at `/reports` (Manager, IT Head, Admin)
- 4 report cards with configurable time window selector (7/14/30/60/90 days)
- Download button triggers `responseType: 'blob'` fetch and auto-saves file to disk
- Shows 403 error if called by insufficient role

**`frontend/src/App.jsx`** — added `/reports` route (Manager, IT Head, Admin).

**`frontend/src/components/layout/Sidebar.jsx`** — added Reports link + fixed remaining `hod` → `it_head` references in NAV_ITEMS and ADMIN_ITEMS.

---

## Summary of New Files

| File | Type | Purpose |
|------|------|---------|
| `backend/app/services/email_service.py` | New | Centralised SMTP email sender |
| `backend/app/services/totp_service.py` | New | Google Authenticator TOTP helpers |
| `backend/app/services/heartbeat_monitor.py` | New | Heartbeat-based threat detection |
| `backend/alembic/versions/016_security_improvements.py` | New | DB migration for all new User fields |
| `frontend/src/pages/SetPassword.jsx` | New | Public invite accept page |
| `frontend/src/pages/SecurityChallenge.jsx` | New | Suspended user identity verification |
| `frontend/src/pages/TotpSetup.jsx` | New | Google Authenticator setup page |
