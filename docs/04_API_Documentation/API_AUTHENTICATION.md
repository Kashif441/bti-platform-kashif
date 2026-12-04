# BTI Platform - API Authentication Deep-Dive

The API has three overlapping but distinct authentication/authorization
layers. This file explains how each one actually flows end-to-end. For secret
generation, storage, and rotation procedures, see `docs/SECRET_MANAGEMENT.md`
- it is not repeated here.

---

## 1. JWT Bearer Authentication (human users)

### 1.1 Login flow

```
POST /auth/login  {email, password}
  → verify bcrypt password hash
  → check account_status BEFORE issuing any token:
       pending_invite    → "check your email" message, no token
       pending_approval  → "awaiting admin approval" message, no token
       under_review      → "under review by IT Head" message, no token
       suspended/suspicious → 403 "SECURITY_CHALLENGE:<status>", no token
       active            → proceed
  → if TOTP enrolled:
       return {requires_totp: true, temp_token: <short-lived JWT>}
  → else:
       return {access_token, refresh_token, token_type: "bearer"}
```

### 1.2 TOTP step (if enrolled)

```
POST /auth/totp/verify  {temp_token, totp_code}
  → verify 6-digit code via pyotp (30s window, ±1 step tolerance)
  → return {access_token, refresh_token, token_type: "bearer"}
```

### 1.3 Authenticated requests

```
Authorization: Bearer <access_token>
  → JWT middleware verifies signature (JWT_SECRET_KEY) and expiry
  → injects current_user into the route handler
  → per-endpoint role dependency checked (require_roles / require_jwt_role)
```

**Known critical issue (B3):** if `JWT_SECRET_KEY` is not set, the app falls
back to a hardcoded `"changeme"` default. Any deployment relying on this
default has completely forgeable authentication. Always set
`JWT_SECRET_KEY` explicitly - see `SETUP.md` §7 and `docs/KNOWN_ISSUES.md`.

### 1.4 Token refresh

```
POST /auth/refresh  {refresh_token}
  → validate refresh token
  → return {access_token}
```

### 1.5 Login lockout

5 consecutive failed login attempts for an account trigger a 15-minute
lockout, tracked per-user in the database (`login_fail_count`,
`login_locked_until`).

### 1.6 Account status gating (full lifecycle)

The `account_status` enum gates login independently of password correctness:

| Status | Meaning | How reached |
|--------|---------|-------------|
| `pending_invite` | Invite sent, password not yet set | `POST /users` by it_head/admin |
| `pending_approval` | Password set, awaiting admin sign-off | `POST /auth/set-password` |
| `active` | Normal, fully active account | `POST /auth/approve-user`, or `POST /auth/reactivate-user` |
| `suspended` | Manually or auto-suspended | `PUT /users/{id}/suspend`, or auto-suspension worker |
| `under_review` | Passed the security-question challenge after suspension, awaiting IT Head reactivation | `POST /auth/answer-security-questions` |
| `suspicious` | Agent heartbeat stopped for too long; force-logged-out | heartbeat monitor (60-min threshold) |

A suspended or suspicious user attempting `/auth/login` is redirected (by the
frontend) into the security-question challenge flow:
`GET /auth/security-questions` → `POST /auth/answer-security-questions` →
`under_review` → IT Head reviews via `GET /users/pending-reactivation` →
`POST /auth/reactivate-user` → `active`.

---

## 2. Agent Token Authentication (Electron Agent → `/ingestion/events`)

The Electron Agent does **not** use JWT. It authenticates with a per-device
agent token sent as a header (commonly `X-Agent-Token`), validated against the
`agent_tokens` table.

Key properties:
- The token is provisioned once per device/user and distributed inside the
  agent's `agent-config.json`.
- The server never stores the plaintext token after migration 024 - it stores
  an HMAC-SHA256 digest, computed with `DB_HMAC_SECRET`. Validation re-hashes
  the incoming token and compares digests.
- Losing `DB_HMAC_SECRET` makes every stored digest permanently
  unverifiable - there is no recovery path except re-provisioning every
  agent. Full procedure, rotation steps, and multi-instance requirements are
  in `docs/SECRET_MANAGEMENT.md` - read that before touching this secret in
  any environment.
- This is a device/token-level credential, not a user session - it has no
  concept of role, TOTP, or `account_status`. A valid agent token only proves
  "this request came from a provisioned device," not "this user is active."

---

## 3. Vault TOTP Session (second factor, storage-only)

Distinct from login TOTP, the Storage module (M9, employee file vault)
requires a **second**, narrower TOTP challenge before an already-authenticated
employee can open the vault:

```
(already holding a valid JWT)
POST /auth/verify-totp  {totp_code}
  → validates code
  → on success: opens a 10-minute vault session in Redis, keyed to the user
  → session auto-extends (TTL refreshed) on each vault call
  → on failure: increments a fail counter
       3 failures → vault locked for 15 minutes, admin notified by email
```

While the vault session is open:
- `POST /storage/vault-access` sends an email notification to the employee
  and logs `VAULT_OPENED` to the immutable audit trail.
- `GET /storage/my-files` and `GET /storage/download/{path}` are gated on an
  active vault session for employee-role callers.
- Every vault file download logs `VAULT_FILE_DOWNLOADED` to the audit trail.

This means a request to a vault endpoint can be rejected for a reason that has
nothing to do with the JWT itself - the JWT can be perfectly valid while the
vault session is simply absent or expired.

---

## 4. Summary Table

| Mechanism | Who uses it | Proves | Where enforced | Related doc |
|-----------|-------------|--------|-----------------|--------------|
| JWT Bearer | Frontend / Swagger / Postman users | "this is user X, with role Y, status active" | `require_roles()` dependency per route | this file, §1 |
| Agent token (HMAC digest) | Electron Agent | "this request came from provisioned device D" | `/ingestion/events` only | `docs/SECRET_MANAGEMENT.md` |
| Vault TOTP session (Redis) | Employees opening the file vault | "this user re-proved their identity in the last 10 minutes" | `/storage/vault-access`, `/storage/my-files`, `/storage/download/{path}` for employee role | this file, §3 |

---

*Last updated: 2026-12-03*
