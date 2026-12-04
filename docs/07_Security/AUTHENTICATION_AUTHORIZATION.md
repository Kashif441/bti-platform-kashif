# BTI Platform - Authentication & Authorization

Deep-dive reference for how identity, session, and access control actually work in the platform.
For the condensed version see `CLAUDE.md` Section 11. For the underlying bugs referenced below,
see `docs/KNOWN_ISSUES.md`.

---

## 1. Human User Authentication

### 1.1 Login flow

```
POST /auth/login {email, password}
  → verify bcrypt password hash
  → check account_status (see state machine below) - may short-circuit here
  → if TOTP enrolled:
      return {requires_totp: true, temp_token}
  → else:
      return {access_token, refresh_token, token_type: "bearer"}

POST /auth/totp/verify {temp_token, totp_code}
  → verify 6-digit code via pyotp (30s window, ±1 step tolerance)
  → return {access_token, refresh_token, token_type: "bearer"}
```

Every subsequent request carries `Authorization: Bearer <access_token>`. JWT middleware verifies
signature and expiry against `JWT_SECRET_KEY`, then injects `current_user` into the route handler.
`POST /auth/refresh` exchanges a valid refresh token for a new access token.

**Login lockout:** 5 consecutive failed password attempts locks the account for 15 minutes
(`login_fail_count`, `login_locked_until` on the `User` row).

### 1.2 Vault access - a second, separate TOTP gate

Logging in does **not** grant access to the file evidence vault (M9). Vault access requires its
own TOTP verification (`POST /auth/verify-totp`), which opens a 10-minute session tracked in
Redis and refreshed on each vault call. Three failed vault-TOTP attempts locks the vault for 15
minutes and notifies an admin. This is intentionally separate from the login TOTP step - a
stolen, already-authenticated session alone is not sufficient to reach the vault.

---

## 2. Account Status Lifecycle

`account_status` is the authoritative state machine for whether a user can log in at all. Values
and transitions:

| Status | Meaning | Entered via | Exit path |
|--------|---------|--------------|-----------|
| `pending_invite` | IT Head/Admin created the account; user has not set a password yet | `POST /users` (IT Head/Admin only) - generates `invite_token` (24h expiry), emails it | User completes `POST /auth/set-password` → `pending_approval` |
| `pending_approval` | Password set; waiting on an Admin to approve | Successful `set-password` | Admin calls `POST /auth/approve-user` → `active`, or `POST /auth/reject-user` → back to `pending_invite` |
| `active` | Normal, fully usable account | Admin approval, or reactivation (see below) | Can move to `suspended` or `suspicious` |
| `suspended` | Manually suspended, or auto-suspended by sustained CRITICAL risk | `PUT /users/{id}/suspend`, or the auto-suspension worker's 30-minute SLA cutoff | User passes the security-question challenge → `under_review` |
| `suspicious` | Agent heartbeat stopped for too long; forced logout | Heartbeat monitor's 60-minute force-logout stage (JWT blacklisted in Redis for 30 min) | User passes the security-question challenge → `under_review` |
| `under_review` | User proved identity via security questions after being suspended/suspicious; waiting on IT Head | `POST /auth/answer-security-questions` success | IT Head calls `POST /auth/reactivate-user` → `active` |

### 2.1 Auto-suspension worker (risk-driven)

Runs as part of the 60-second scheduler loop:
- **Phase 1 (10 min):** an open HIGH/CRITICAL incident older than `AUTO_SUSPEND_ALERT_MINUTES`
  (10) triggers an email to all IT Heads with a "Suspend Now" link; logged as
  `SUSPENSION_ALERT_SENT`.
- **Phase 2 (30 min):** if still unresolved at `AUTO_SUSPEND_MINUTES` (30), the user is
  auto-suspended (`account_status = suspended`), logged as `USER_AUTO_SUSPENDED_ALERT`.

### 2.2 Heartbeat monitor (agent-silence-driven)

Also runs every 60 seconds, independent of risk score:
- **Stage 1 (30 min grace):** no ingestion heartbeat from a user's agent for
  `HEARTBEAT_GRACE_MINUTES` (30) → email alert to IT Head + Admin, logged as `HEARTBEAT_MISSED`.
- **Stage 2 (60 min force):** at `HEARTBEAT_FORCE_LOGOUT_MINUTES` (60) → `account_status =
  suspicious`, active JWT blacklisted in Redis for 30 minutes, logged as
  `USER_FORCE_LOGOUT_HEARTBEAT`.

### 2.3 Getting back in: the security-question challenge

A `suspended` or `suspicious` user is redirected from login to `/security-challenge`. They answer
3 previously-set security questions (bcrypt-hashed answers, set once at onboarding via
`SetSecurityQuestions.jsx`). A correct answer moves the account to `under_review` and notifies the
IT Head - it does **not** restore `active` status directly. Only an explicit IT Head/Admin
`reactivate-user` call does that. This two-step design means a user who passes the identity
challenge still needs human sign-off before regaining access.

---

## 3. Role Hierarchy and Access

`CLAUDE.md` Section 11 lists a six-role hierarchy: `employee → analyst → team_lead → manager →
hod → admin`, each tier adding access on top of the previous one (Dashboard/Alerts/Incidents/
Users/Hunt/Storage at `analyst`; +Heatmap at `team_lead`; +Assets/Connectors/Audit at `manager`;
+Settings at `hod`; full access at `admin`).

**Note - role model inconsistency (unreconciled):** The demo accounts documented in
`docs/SETUP.md` and the security-hardening changelog describe a different, flatter role set:
`admin`, `it_head`, `analyst`, `employee` - with `hod` explicitly renamed to `it_head` in a later
migration (`016_security_improvements.py`), and no separate `team_lead`/`manager` tier called out
in the demo accounts or the IT Head/Admin-gated endpoints added since. It is not clear from the
documentation alone whether `team_lead` and `manager` were dropped, merged into `it_head`, or
simply left out of the demo seed data. **This should be reconciled against the current
`UserRole` enum in `backend/app/models/user.py` and `frontend/src/utils/auth.js` before relying on
either description as authoritative** - this document intentionally does not resolve the
discrepancy.

What is consistent across both descriptions: role checks are enforced server-side on every
protected endpoint (`require_roles()` / `require_jwt_role()`), and the frontend route guards
(`PrivateRoute`) are UI convenience only, not a security boundary - confirmed by the documented
behavior that a direct API call with an employee JWT against a management endpoint returns 403
regardless of what the frontend would have allowed.

---

## 4. Electron Agent Authentication (Machine-to-Machine)

The Electron agent does not use the human JWT/TOTP path at all. It authenticates with a
per-device bearer token issued at provisioning time and validated against an HMAC-SHA256 digest
stored in the `agent_tokens` table (keyed by `DB_HMAC_SECRET`). See `docs/SECRET_MANAGEMENT.md`
for the full generation, storage, rotation, and recovery story - the key properties relevant here:

- The plaintext token is shown once, at provisioning; the server only ever stores and compares
  digests.
- All backend instances sharing the `agent_tokens` table must use the same `DB_HMAC_SECRET`, or
  validation fails intermittently and confusingly.
- Rotating `DB_HMAC_SECRET` invalidates every issued agent token - there is no zero-downtime
  rotation path today.

---

*Last updated: 2026-12-03*
