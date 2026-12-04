# BTI Platform - Security Requirements

This document states the security requirements the platform is expected to meet, split into
requirements that are **implemented today** and requirements that are **known gaps** against
open bugs tracked in `docs/KNOWN_ISSUES.md`. It does not repeat architecture detail already
covered in `CLAUDE.md` or `docs/ARCHITECTURE.md`.

---

## 1. Implemented Requirements

| # | Requirement | Status | Implementation |
|---|-------------|--------|-----------------|
| SR1 | Passwords must meet a minimum complexity bar | Met | `SetPasswordRequest`: 8–128 chars, requires uppercase, lowercase, digit, and special character (Pydantic `field_validator`) |
| SR2 | Repeated failed logins must lock the account temporarily | Met | 5 failed attempts → 15-minute lockout, tracked per-user in DB (`login_fail_count`, `login_locked_until`) |
| SR3 | Login must support a second factor | Met | TOTP (Google Authenticator / `pyotp`) - 6-digit code, 30s window ±1, enrolled via `/auth/setup-totp` + `/auth/confirm-totp` |
| SR4 | Access to the file evidence vault must require a second, separate authentication step | Met | Vault access requires its own TOTP-verified session (10-minute Redis-backed session, auto-refreshed on activity); 3 failed attempts locks the vault for 15 minutes and notifies an admin |
| SR5 | Electron agent credentials must not be recoverable from storage if the database is compromised | Met | Agent tokens are stored as HMAC-SHA256 digests (`DB_HMAC_SECRET`), never as plaintext; the plaintext token is shown to the operator exactly once at provisioning. Full lifecycle - generation, rotation, migration (024), recovery-if-lost - is documented in `docs/SECRET_MANAGEMENT.md` and is not repeated here. |
| SR6 | Every API endpoint must enforce role-based access on the server, not just in the UI | Met | `require_roles()` / `require_jwt_role()` dependency on every protected route. Verified behavior: an employee JWT against `/incidents` or `/alerts` returns 403 even when called directly (bypassing the frontend) |
| SR7 | Security-relevant actions must be recorded in a tamper-resistant, append-only log | Partially met | `AuditLog` is insert-only (code never issues UPDATE/DELETE against it) and each record carries a SHA-256 hash computed from `(id, actor, created_at)`. There is **no hash-chaining** between records - see `docs/07_Security/THREAT_MODEL.md` for why this limits the tamper-evidence guarantee |
| SR8 | All inbound API request bodies must be validated before reaching business logic | Met | Pydantic `Field` constraints across `auth.py` and `users.py` schemas (length bounds, regex patterns, `EmailStr`, numeric bounds); FastAPI returns `422 Unprocessable Entity` with field-level errors on violation |
| SR9 | User account state changes must follow a defined lifecycle with owner-side control | Met | `account_status` enum (`pending_invite → pending_approval → active / suspended / under_review / suspicious`) - see `docs/07_Security/AUTHENTICATION_AUTHORIZATION.md` for the full state machine |

---

## 2. Open Requirements (Not Yet Met)

These map directly to open entries in `docs/KNOWN_ISSUES.md`. They are requirements the platform
is expected to meet before any deployment outside a trusted local dev environment, and must not be
closed here without owner approval per `CLAUDE.md` Section 0.

| # | Requirement | Status | Gap / Bug Reference |
|---|-------------|--------|----------------------|
| SR10 | CORS must not combine a wildcard origin with credentialed requests | **Open** | `backend/app/main.py` currently sets `allow_origins=["*"]` together with `allow_credentials=True`. This combination is rejected by the browser CORS spec itself and is a critical exposure in any non-local deployment. **Required fix:** replace `"*"` with an explicit allowlist read from the `CORS_ORIGINS` env var (Bug **B2**) |
| SR11 | The JWT signing secret must never have a working default value | **Open** | `backend/app/core/config.py` (~line 25) currently falls back to `"changeme"` if `JWT_SECRET_KEY` is unset. Any environment that forgets to set this env var has a publicly known signing key - tokens can be forged. **Required fix:** make the Pydantic Settings field required (no default), so the app refuses to start rather than start insecurely (Bug **B3**) |
| SR12 | Traffic between clients and the platform must be encrypted in transit | **Open** | No TLS termination is built into the Docker Compose stack; all traffic is plaintext HTTP by default. `docs/SETUP.md` notes this is required to add via a reverse proxy (Nginx/Traefik) before any real deployment - not yet done |
| SR13 | Infrastructure credentials must not ship with default values in production | **Open** | `docker-compose.yml` / `.env.example` ship default MinIO (`minioadmin` / `minioadminpassword`) and PostgreSQL (`bti_secret_123`) credentials. Acceptable for local dev only; must be rotated to strong, unique values before any shared or production deployment |

---

## 3. Requirements Explicitly Out of Scope for This FYP

- Formal data retention / right-to-erasure policy for behavioral telemetry (see `docs/07_Security/DATA_PRIVACY.md` - flagged as a gap, not a committed requirement at this stage)
- Hash-chained or externally-anchored tamper-evidence for the audit log (current SHA-256 per-record hashing is a lighter-weight control - see `docs/07_Security/THREAT_MODEL.md`)
- Formal penetration test or third-party security audit

---

*Last updated: 2026-12-03*
