# BTI Platform - API Versioning

## 1. Current State

- The entire API is served under a single prefix: `/api/v1`.
- No `v2` (or any other version) exists anywhere in the codebase.
- There is no deprecation policy, no version-negotiation mechanism (no
  `Accept-Version` header, no per-route version flags), and no changelog that
  tracks breaking vs. non-breaking API changes separately from the general
  project changelog.
- In practice, every change to an endpoint so far has been made in place
  under `/api/v1` (e.g. the account-lifecycle and reports endpoints added by
  the 2026-10-10 security changelog were added as new routes under the same
  `v1` prefix, not as a new version).

This is adequate for an academic FYP with a single frontend consumer and no
external third-party API clients, but it has no answer for what happens if a
breaking change becomes necessary later (e.g. during a post-FYP productization
effort).

---

## 2. Proposed Policy (Recommendation - Not Yet Implemented)

The following is a reasonable, low-overhead policy to adopt **before** the
first breaking change is made. It is a recommendation, not a description of
existing enforced behavior.

### 2.1 What counts as breaking vs. additive

| Change type | Breaking? | Examples |
|-------------|-----------|----------|
| Add a new endpoint | No | `POST /reports/custom-export` |
| Add a new optional field to a request/response | No | Adding `department_id` as an optional filter |
| Add a new enum value that existing clients can safely ignore | Usually no | New `account_status` value, new alert channel |
| Remove or rename a field | Yes | Renaming `composite` to `composite_score` in `/risk/scores` |
| Change a field's type or meaning | Yes | Changing `risk_band` from a string enum to a numeric code |
| Change authentication requirements on an existing route | Yes | Requiring vault TOTP on a route that didn't need it before |
| Change default behavior without a flag | Yes | Changing `is_synthetic` default handling (see `API_ERROR_HANDLING.md` §3.2) |

### 2.2 How to introduce a breaking change

1. **Prefer additive change first.** Most apparent "breaking changes" can be
   done as a new optional field or a new endpoint instead.
2. **If truly breaking, introduce `/api/v2`** as a parallel prefix, mounted
   alongside `/api/v1` in `backend/app/api/v1/router.py` (and a sibling
   `v2` router), rather than mutating `v1` in place.
3. **Keep `v1` alive** for a announced deprecation window (suggest: at least
   one full sprint/release cycle for this project's cadence) before removing
   it, so the Electron Agent and frontend can be migrated without a
   coordinated simultaneous deploy.
4. **Record the change** in `docs/DECISIONS.md` using the existing decision
   template - a versioning change is exactly the kind of architectural
   decision that file is meant to capture.

### 2.3 Why this matters specifically for this project

Two consumers currently hard-code the `v1` path and have no version
negotiation of their own: the React frontend (`VITE_API_URL` build arg) and
the Electron Agent (`agent-config.json` → `server_url`). A breaking change
made in place under `/api/v1` would silently break whichever of these two
clients wasn't redeployed in lockstep - this is a real operational risk given
the project's own documented Windows volume-mount/no-auto-reload friction
(see `SETUP.md` and `CLAUDE.md` §13).

---

*Last updated: 2026-12-03*
