# BTI Platform — Supervisor Improvement Plan

> Meeting date: 08/10/2026

---

## 1. Role-Based Authentication — Invite + Approval Flow

**Problem:** Admin creates user accounts and knows every user's password. A fake employee account could be created and used without accountability.

**Solution:** Replace direct account creation with a two-step invite + email verification + IT Head/Admin approval flow.

### Flow
1. **IT Head** creates user (name, email, role, department — no password)
2. System generates a secure invite token and sends invite link to the user's email
3. User clicks link → sets their own password → account moves to `pending_approval`
4. **Admin** sees pending accounts in approvals panel → approves or rejects
5. On approval → account becomes active, confirmation email sent to user

### Role Changes
- Rename `hod` role to `it_head` everywhere (DB enum, models, API, frontend)
- Updated role hierarchy:

| Role | Access |
|------|--------|
| `employee` | Storage vault only |
| `analyst` | Dashboard, Alerts, Incidents, Users, Hunt, Storage |
| `team_lead` | + Heatmap |
| `manager` | + Assets, Connectors, Audit |
| `it_head` | + Create users, Send invites |
| `admin` | Full access + Approve/reject accounts |

### User Model Changes
- `invite_token` — secure random token (`secrets.token_urlsafe(32)`)
- `invite_token_expiry` — 24-hour expiry
- `status` enum — `pending_invite` / `pending_approval` / `active` / `suspended` / `under_review` / `suspicious`
- `is_active` — boolean, only true after admin approval

### New Endpoints
| Endpoint | Role | Description |
|----------|------|-------------|
| `POST /auth/set-password?token=xxx` | Public | Validate invite token, set password, mark pending_approval |
| `POST /auth/approve-user` | Admin | Approve account, set active, send confirmation email |
| `POST /auth/resend-invite` | IT Head | Resend invite email to user |

### Frontend Changes
- Create User form: remove password field, add "Send Invite" button (IT Head only)
- Public `/set-password` page — no auth required
- Pending approvals panel — admin only, approve/reject accounts

### Technology
- Token: Python `secrets.token_urlsafe(32)` (built-in)
- Email: existing SMTP config in `app/core/config.py`
- `FRONTEND_URL` env var needed for invite link in email

---

## 2. Vault Security — TOTP (Google Authenticator)

**Problem:** Any logged-in employee can directly access their storage vault. If someone else is on their PC, they can access vault data.

**Solution:** Require Google Authenticator TOTP verification before every vault access.

### Flow
1. **First login:** employee is shown a QR code → scans with Google Authenticator app
2. **Every vault access:** employee opens Google Authenticator → enters 6-digit code → vault opens
3. Code expires every 30 seconds — useless if intercepted

### Why TOTP over Email OTP
Email OTP is ineffective here because the attacker is already on the same PC and has access to the inbox. TOTP requires the employee's physical phone.

### Additional Vault Protections
- **Auto-lock** — vault locks after 10 min of inactivity (Redis session timer)
- **Lockout** — 3 failed TOTP attempts → vault locked, admin notified
- **Email notification** — employee receives email on every vault access ("Your vault was accessed at [time] from IP [x]")
- **AuditLog** — every vault open and download logged

### User Model Changes
- `totp_secret` — encrypted TOTP secret key stored in DB

### New Endpoints
| Endpoint | Role | Description |
|----------|------|-------------|
| `POST /auth/setup-totp` | Employee | Generate TOTP secret, return QR code URI |
| `POST /auth/verify-totp` | Employee | Validate 6-digit code before vault access |

### Frontend Changes
- TOTP setup page — show QR code on first login
- TOTP verification modal — shown before vault access every time

### Technology
- Backend: `pyotp` library (new dependency)
- Frontend: `qrcode.react` (new package)

---

## 3. Auto-Suspension on High Risk

**Problem:** When a user is flagged HIGH/CRITICAL, the system sends an alert but waits indefinitely for IT Head to manually suspend — leaving a threat active.

**Solution:** Give IT Head a 10-minute window to act manually. If no action, system auto-suspends. On next login, user must pass a security questions challenge.

### Flow
1. Risk score goes HIGH/CRITICAL → alert sent
2. **IT Head notified** with "Suspend Now" button + 10-minute countdown
3. If IT Head acts within 10 min → manual suspension
4. If no action in 10 min → **system auto-suspends** the account
5. Suspended user tries to login → **security questions form** shown instead of dashboard
6. User answers correctly → status set to `under_review`, IT Head notified
7. IT Head reviews and re-activates manually
8. User answers wrong → login blocked, IT Head notified of failed attempt

### Security Questions Setup
- During first login onboarding, employee sets 3 security questions and answers
- Answers stored **hashed** in DB (never plaintext)
- Example questions: "What was your first pet's name?", "What city were you born in?"

### User Model Changes
- `security_question_1`, `security_question_2`, `security_question_3`
- `security_answer_1_hash`, `security_answer_2_hash`, `security_answer_3_hash`

### New Endpoints
| Endpoint | Role | Description |
|----------|------|-------------|
| `POST /auth/answer-security-questions` | Public (suspended user) | Validate answers, set status to under_review, notify IT Head |

### APScheduler Job
- Every 60s: check unacted HIGH/CRITICAL alerts older than 10 min → auto-suspend user
- Fits existing `bti_scheduler` container pattern

### Frontend Changes
- IT Head alert notification with "Suspend Now" button + countdown timer
- Security questions onboarding step on first login
- Security questions form on login when account is suspended
- IT Head re-activation panel — pending under_review accounts

### AuditLog
- Every suspension (manual + auto), re-activation, failed security answer logged

---

## 4. Heartbeat Monitoring — Agent Resilience

**Problem:** If an employee closes/kills the Electron agent, monitoring stops. This could be intentional (insider threat trying to avoid detection).

**Solution:** Treat a stopped heartbeat as a threat indicator. Grace period → auto-flag → force logout → security challenge on re-login.

### Flow
1. Electron agent sends **hourly heartbeat** to `/api/v1/ingestion/events` (already implemented)
2. APScheduler checks all users every 60s for missed heartbeats
3. If `last_heartbeat > 30 min ago` → **grace period starts** (Redis timer)
4. If heartbeat resumes within grace period → no action
5. If grace period expires (still no heartbeat) → **auto-flag user as suspicious**, elevate risk score, send alert to IT Head + Admin
6. If another window passes with no heartbeat → **force logout** (invalidate JWT in Redis), set status to `suspicious`
7. User tries to login → **security questions challenge** (same flow as suspension)
8. Passes → `under_review`, IT Head notified for manual re-activation

### Electron Agent Change
- **Minimize to system tray on window close** instead of quitting
- Monitoring continues silently in background
- Real close only possible via tray icon → Exit

### User Model Changes
- `last_heartbeat` — timestamp updated on every heartbeat received

### APScheduler Jobs (added to existing scheduler)
- Every 60s: check `last_heartbeat` for all active users
- Grace period logic stored in Redis (TTL-based timer)
- Auto-flag + force logout on expiry

### AuditLog
- Heartbeat miss, flag, force-logout events all logged

---

## 5. Validation Rules + Field Format + Output Generate ✅

### Validation Rules + Field Format (DONE)
- All `auth.py` request schemas updated with `Field(min_length, max_length, pattern, gt)`
- Password strength validation via `@field_validator` (uppercase, lowercase, digit, special char)
- `UserCreate.email` uses `EmailStr` for RFC-compliant email validation
- `UserCreate.role` validated against allowed set via `@field_validator`
- `VerifyTotpRequest.code` enforces exactly 6 digits with regex `^\d{6}$`
- FastAPI returns HTTP 422 with per-field errors automatically

### Output Generate (DONE)
- New `backend/app/api/v1/endpoints/reports.py` using ReportLab
- 4 report types: Incident PDF, Alert PDF, Risk Summary PDF, Audit CSV
- New frontend page `frontend/src/pages/Reports.jsx` at `/reports`
- Reports nav item added to Sidebar for Manager, IT Head, Admin

---

## 6. Tamper-Evident Audit Trail (Real Audit Trail)

**Problem:** The audit log was just an activity/event log — no chain of custody, no tamper detection, no distinction between human and system actions, no before/after state capture.

**Solution:** Rebuilt the audit trail as a proper tamper-evident ledger with SHA-256 hash chaining, human/system categorisation, and before/after state capture.

### Hash Chaining
- Every audit record stores a SHA-256 hash computed from: `prev_hash | actor | action | entity_type | entity_id | timestamp | json(detail)`
- First record seeds with the string `"GENESIS"`
- `hash_ts` column stores the exact ISO timestamp used during hash computation (prevents mismatch with PostgreSQL `server_default`)
- `GET /audit/verify-chain?limit=N` endpoint walks all hashed records oldest→newest, re-computes each hash and detects any tampering

### New DB Columns on `audit_log`
| Column | Type | Purpose |
|--------|------|---------|
| `hash` | TEXT | SHA-256 of this record chained to previous |
| `hash_ts` | TEXT | ISO timestamp used when computing hash |
| `before_value` | JSONB | Entity state before the action |
| `after_value` | JSONB | Entity state after the action |
| `category` | VARCHAR(20) | `'human'` or `'system'` |

### Single Write Point
- `write_audit()` in `app/services/audit_service.py` is the only function allowed to insert audit records
- Handles: hash chaining, `hash_ts` capture, category detection, before/after state
- All direct `AuditLog()` inserts in `storage.py`, `users.py`, `incidents.py`, `auth.py` migrated to `write_audit()`

### Human vs System Categorisation
- `_HUMAN_ACTIONS` set defines 30+ action strings performed by real users (login, suspend, vault access, recovery, incident management, security challenge, etc.)
- All other actions default to `'system'` (ML pipeline, background workers, scheduler)
- SQL backfill applied to existing records

### Before/After State Capture
Key state-change actions now record the full before→after transition:
- `USER_SUSPENDED` — `{account_status: active}` → `{account_status: suspended}`
- `USER_REINSTATED` — `{account_status: suspended}` → `{account_status: active}`
- `SECURITY_CHALLENGE_PASSED` — `{account_status: suspended}` → `{account_status: active}`
- `RECOVERY_REQUEST_APPROVED/REJECTED` — full request state transition

### Frontend (Audit.jsx) — Redesigned
- **Left panel:** user list with search, color-coded risk avatars, last-seen time
- **Right panel:** two-row toolbar (context bar + filter bar)
- **Category tabs:** All / Human Actions / System Events
- **Date range tabs:** Today / 7d / 30d / All
- **Action dropdown filter**
- **Before→After banner:** amber highlight in expanded row when state change captured
- **SHA-256 copy button:** one-click copy of record hash
- **Verify Chain button:** calls `/audit/verify-chain`, shows pass/fail result inline

---

## 7. Auto-Suspension Bug Fix — Timezone Mismatch

**Problem:** The `bti_scheduler` container was crashing every 60 seconds with `can't compare offset-naive and offset-aware datetimes`. Auto-suspension never fired.

**Root cause:** `auto_suspension_worker.py` used `datetime.utcnow()` (naive, no timezone) but `IncidentCase.created_at` from PostgreSQL returns timezone-aware datetimes (`+00:00`). Python refuses to compare them.

**Fix:** Changed `datetime.utcnow()` → `datetime.now(timezone.utc)` in `auto_suspension_worker.py` so both sides of every datetime comparison are timezone-aware.

---

## 8. Storage Vault — Recovery Request Email Lookup Fix

**Problem:** Recovery request approval was failing with `ValueError: invalid literal for int() with base 10` when `user_id` was stored as an email string instead of an integer ID.

**Fix:** Changed lookup in `storage.py` to try email match first, then fall back to integer ID cast:
```python
employee = db.query(User).filter(User.email == req.user_id).first()
if not employee:
    try:
        employee = db.query(User).filter(User.id == int(req.user_id)).first()
    except (ValueError, TypeError):
        employee = None
```

---

## 9. UI Improvements

### Alerts Page — Full Redesign
- **Before:** Stacked accordion cards, one per endpoint, expand to show tabs
- **After:** Two-pane layout — left sidebar lists endpoints with severity dot + alert count badge; right pane shows selected endpoint's alerts and activity tabs (USB / VPN / Email)
- Active endpoint highlighted with blue left border
- Top bar shows severity count chips (Critical / High / Medium) and filter pills
- Alert cards have left severity strip, stacked badge row, and a dedicated action column
- First endpoint auto-selected on load
- All logic (API calls, grouping, SSE stream, SHAP explain, ack handler) unchanged

### UserManagement Page
- Removed decorative description text (`— Auto-suspend will trigger when countdown reaches 0`) from Suspension Required panel header
- Removed decorative description text from Suspended Accounts panel header

### TopNav — Removed Unused Buttons
- Removed **"+ New Incident"** button (had no `onClick` handler, never wired to any endpoint)
- Removed **Bell notification button** (had no `onClick` handler, badge count was decorative)

---

## Summary of New Dependencies

| Package | Side | Purpose |
|---------|------|---------|
| `pyotp` | Backend | TOTP generation + verification |
| `qrcode.react` | Frontend | QR code display for TOTP setup |

All other changes use existing stack (FastAPI, SQLAlchemy, Alembic, APScheduler, Redis, SMTP, React, Tailwind).

---

## Summary of New/Modified Endpoints

| Endpoint | Method | Role | Purpose |
|----------|--------|------|---------|
| `/auth/set-password` | POST | Public | Accept invite token, set password |
| `/auth/approve-user` | POST | Admin | Approve pending account |
| `/auth/resend-invite` | POST | IT Head | Resend invite email |
| `/auth/setup-totp` | POST | Employee | Generate TOTP secret + QR code |
| `/auth/verify-totp` | POST | Employee | Verify 6-digit TOTP code |
| `/auth/answer-security-questions` | POST | Public (suspended) | Validate security answers |
| `/users` (create) | POST | IT Head only | Modified — no password field |
| `/auth/approve-user` (new) | POST | Admin only | Account activation |

---

## New Frontend Pages / Components

| Page/Component | Access | Purpose |
|----------------|--------|---------|
| `/set-password` | Public | Invite link landing page |
| TOTP Setup page | Employee | First login QR code setup |
| TOTP modal | Employee | Pre-vault verification |
| Pending approvals panel | Admin | Approve/reject new accounts |
| Security questions onboarding | Employee | First login question setup |
| Security questions challenge | Public (suspended) | Login challenge for suspended users |
| IT Head alert panel | IT Head | Suspend Now + countdown |
| Re-activation panel | IT Head | Approve under_review accounts |
