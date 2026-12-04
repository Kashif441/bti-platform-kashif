# BTI Platform - API Overview

This file is a short orientation to the BTI Platform REST API. For the full
per-endpoint reference (request/response shapes), see `docs/API_DOCUMENTATION.md`.
For a machine-readable, importable collection, see `docs/BTI_API_Collection.postman.json`.
For the consolidated endpoint index (including newer endpoints not yet fully
detailed in `API_DOCUMENTATION.md`), see `API_ENDPOINTS.md` in this folder.

---

## 1. Base URL and Versioning

| Item | Value |
|------|-------|
| Base URL (local dev) | `http://localhost:8000/api/v1` |
| Current version | `v1` - the only version that exists |
| Versioning scheme | Single path-prefixed version (`/api/v1`). No `v2` exists. No formal deprecation policy exists yet. |

See `API_VERSIONING.md` for a proposed policy to adopt before any breaking change is made.

---

## 2. Content Type

All requests and responses use `application/json`, except:
- File upload endpoints (`/storage/upload`), which use `multipart/form-data`.
- Report export endpoints (`/reports/*/pdf`, `/reports/audit/csv`), which return
  `application/pdf` or `text/csv` binary/streamed responses.

---

## 3. Authentication Model (Summary)

The API uses **two distinct authentication mechanisms** depending on the caller.
See `API_AUTHENTICATION.md` for the full deep-dive.

| Caller | Mechanism | Header |
|--------|-----------|--------|
| Human user (frontend, Swagger UI, Postman) | JWT Bearer token, issued at `/auth/login`, optionally gated by a TOTP step | `Authorization: Bearer <access_token>` |
| Electron Agent (endpoint telemetry) | Per-device agent token, stored server-side as an HMAC-SHA256 digest | `X-Agent-Token: <token>` (see `docs/SECRET_MANAGEMENT.md`) |
| Employee vault access (file storage) | A *second* short-lived TOTP session on top of the normal JWT, scoped only to `/storage/*` | Implicit - Redis-backed session keyed to the user |

Two models therefore apply on the same API surface: most endpoints only need a
valid JWT; ingestion endpoints only accept an agent token; a handful of storage
endpoints require both a valid JWT **and** an active vault TOTP session.

---

## 4. Role Model

**Caution - role model has changed over the project's history and the two
sources describing it do not fully agree; reconcile against the live
`UserRole` enum in `backend/app/models/user.py` before relying on this table.**

- `CLAUDE.md` (2026-11-16 audit) describes a 6-role hierarchy:
  `employee < analyst < team_lead < manager < hod < admin`.
- The security changelog (2026-10-10, supervisor-directed) describes a rename
  of `hod` → `it_head`, and the seeded demo accounts (`SETUP.md`) only
  reference 4 roles: `admin`, `it_head` (ithead@bti.local), `analyst`,
  `employee`. It is not clear from the docs alone whether `team_lead` and
  `manager` still exist as intermediate roles or were folded away.

Until this is verified against `ROLE_HIERARCHY` in
`frontend/src/utils/auth.js` and the `UserRole` enum in the backend, treat the
table below as **best-available, not authoritative**:

| Role | Typical access (per CLAUDE.md §11, adjusted for the `it_head` rename) |
|------|------------------------------------------------------------------------|
| `employee` | Storage vault, Electron agent download, file scan history only |
| `analyst` | Dashboard, Alerts, Incidents, Users (read), Hunt, Storage |
| `team_lead` [UNVERIFIED - may no longer exist] | + Heatmap |
| `manager` [UNVERIFIED - may no longer exist] | + Assets, Connectors, Audit, Reports |
| `it_head` (formerly `hod`) | + Settings, user invite/suspend/reactivate workflows, pending-approval/pending-suspension/pending-reactivation panels |
| `admin` | Full access, including User Management and account approval |

**Action item for whoever owns documentation upkeep:** grep
`backend/app/models/user.py` for the `UserRole` enum and
`frontend/src/utils/auth.js` for `ROLE_HIERARCHY`, then update this table and
remove the `[UNVERIFIED]` markers.

---

## 5. How These Documents Relate

| Need | Go to |
|------|-------|
| Exact request/response schema for a specific endpoint | `docs/API_DOCUMENTATION.md` |
| Import into Postman / fire real requests | `docs/BTI_API_Collection.postman.json` |
| One-page index of every endpoint, including newer account-lifecycle and reporting endpoints | `API_ENDPOINTS.md` (this folder) |
| How login, TOTP, agent tokens, and vault sessions actually work end-to-end | `API_AUTHENTICATION.md` (this folder) |
| What an error response looks like and known cases where errors are mishandled | `API_ERROR_HANDLING.md` (this folder) |
| Policy for introducing `v2` or breaking changes | `API_VERSIONING.md` (this folder) |
| Secret rotation and HMAC key management for agent tokens | `docs/SECRET_MANAGEMENT.md` |

---

*Last updated: 2026-12-03*
