# BTI Platform - Consolidated API Endpoint Index

A single-page index of every known API endpoint, grouped by module. This is an
index, not a schema reference - for request/response bodies, see
`docs/API_DOCUMENTATION.md` (older endpoints) and `docs/BTI_API_Collection.postman.json`.
Endpoints below marked **[NEW]** were introduced by the 2026-10-10 security
changelog and are not yet documented in `docs/API_DOCUMENTATION.md`.

Status column uses: ✅ documented elsewhere · ⚠️ known bug (see `docs/KNOWN_ISSUES.md`) · ❓ schema/behavior unverified.

---

## Authentication (`/auth`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| POST | `/auth/login` | none | Email+password login; may return `requires_totp` | ✅ |
| POST | `/auth/totp/verify` | temp token | Complete login with TOTP code | ✅ |
| POST | `/auth/refresh` | refresh token | Issue new access token | ✅ |
| POST | `/auth/logout` | bearer | Invalidate current session | ✅ |
| POST | `/auth/set-password` **[NEW]** | invite token (public) | First-time password set from invite link; moves account to `pending_approval` | ❓ |
| POST | `/auth/approve-user` **[NEW]** | admin | Approve a `pending_approval`/`under_review` account → `active` | ❓ |
| POST | `/auth/reject-user` **[NEW]** | admin | Reject account → back to `pending_invite` | ❓ |
| POST | `/auth/resend-invite` **[NEW]** | it_head, admin | Regenerate and resend invite token | ❓ |
| POST | `/auth/setup-totp` **[NEW]** | bearer | Generate TOTP secret + QR provisioning URI | ❓ |
| POST | `/auth/confirm-totp` **[NEW]** | bearer | Confirm TOTP enrollment with first code | ❓ |
| POST | `/auth/verify-totp` **[NEW]** | bearer | Verify TOTP for vault access; opens 10-min Redis vault session | ❓ |
| POST | `/auth/set-security-questions` **[NEW]** | bearer | Set 3 security questions + bcrypt-hashed answers | ❓ |
| GET | `/auth/security-questions` **[NEW]** | none (public) | Fetch question text (not answers) for a suspended user by email | ❓ |
| POST | `/auth/answer-security-questions` **[NEW]** | none (public) | Validate answers; on pass, account → `under_review` | ❓ |
| POST | `/auth/reactivate-user` **[NEW]** | it_head, admin | Move `under_review` account back to `active` | ❓ |

## Ingestion (`/ingestion`) - M1

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| POST | `/ingestion/events` | agent token | Receive telemetry event; publishes to RabbitMQ `raw_events` | ✅ |
| GET | `/ingestion/events` | analyst+ | List ingested events | ❓ |

## Anomaly (`/anomaly`) - M3

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/anomaly/scores` | analyst+ | ML anomaly scores for all users | ✅ |
| GET | `/anomaly/scores/{user_id}` | analyst+ | Anomaly scores for one user | ✅ |

## Risk (`/risk`) - M4

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/risk/scores` | analyst+ | Composite risk scores for all users | ⚠️ B5 - may silently return `is_synthetic: true` |
| GET | `/risk/scores/{user_id}` | analyst+ | Risk score for one user | ⚠️ same as above |

## Explain (`/explain`) - M5

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/explain/{event_id}` | analyst+ | SHAP explanation for one event | ✅ |
| GET | `/explain/user/{user_id}` | analyst+ | Aggregated SHAP explanation for a user | ✅ |

## Hunt (`/hunt`) - M5.1

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| POST | `/hunt/query` | analyst+ | NLP threat-hunting query | ❓ |
| GET | `/hunt/results` | analyst+ | List past hunt results | ❓ |

## Alerts (`/alerts`) - M6

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/alerts` | analyst+ | List alerts, paginated | ✅ |
| GET | `/alerts/{id}` | analyst+ | Alert detail | ✅ |
| POST | `/alerts/{id}/acknowledge` | analyst+ | Acknowledge (stops SLA timer) | ✅ |
| POST | `/alerts/{id}/escalate` | analyst+ | Manually escalate | ✅ |

## Incidents (`/incidents`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/incidents` | analyst+ | List SOC cases | ✅ |
| POST | `/incidents` | analyst+ | Create case manually | ✅ |
| GET | `/incidents/{id}` | analyst+ | Case detail incl. MITRE TTPs | ✅ |
| PATCH | `/incidents/{id}` | analyst+ | Update status | ✅ |
| POST | `/incidents/{id}/export` | analyst+ | Export incident as PDF | ⚠️ B1 - `ImportError`, currently broken |

## Audit (`/audit`) - M7

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/audit/logs` | manager+ | List immutable audit entries | ✅ |
| GET | `/audit/logs/{id}` | manager+ | Single audit entry | ✅ |

## Heatmap (`/heatmap`) - M8

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/heatmap` | team_lead+ | Department-level risk heatmap | ✅ |

## Storage (`/storage`) - M9

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| POST | `/storage/upload` | all roles | Upload to MinIO evidence vault | ✅ |
| GET | `/storage/files` | all roles | List own uploaded files | ✅ |
| GET | `/storage/download/{key}` | all roles | Presigned download URL | ⚠️ B4 - hardcoded `localhost:9000` |
| DELETE | `/storage/{key}` | all roles | Delete a file | ✅ |
| POST | `/storage/vault-access` **[NEW]** | bearer + vault TOTP | Open vault session; emails employee; logs `VAULT_OPENED` | ❓ |
| GET | `/storage/my-files` **[NEW]** | employee (TOTP-gated) | List own vault files | ❓ |

## Assets (`/assets`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/assets` | manager+ | List Crown Jewel assets | ✅ |
| POST | `/assets` | manager+ | Register a new asset | ✅ |
| PUT | `/assets/{id}` | manager+ | Update asset tier/metadata | ✅ |
| DELETE | `/assets/{id}` | manager+ | Remove an asset | ✅ |

## Baseline (`/baseline`) - M2

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/baseline/{user_id}` | analyst+ | 14-day rolling baseline | ✅ |
| POST | `/baseline/recompute` | admin | Manual recompute trigger | ✅ |

## Users (`/users`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/users` | analyst+ | List users | ✅ |
| GET | `/users/{id}` | analyst+ | User profile | ✅ |
| PUT | `/users/{id}` | admin | Update user/role | ✅ |
| DELETE | `/users/{id}` | admin | Delete account | ✅ |
| POST | `/users` **[NEW]** | it_head, admin | Create user via invite (no password field; sends invite email) | ❓ |
| GET | `/users/pending-approval` **[NEW]** | admin | List `pending_approval` + `under_review` accounts | ❓ |
| PUT | `/users/{id}/suspend` **[NEW]** | admin, it_head | Set `account_status = suspended` | ❓ |
| PUT | `/users/{id}/reinstate` **[NEW]** | admin, it_head | Set `account_status = active` | ❓ |
| GET | `/users/pending-suspension` **[NEW]** | it_head, admin | Users with open HIGH/CRITICAL incidents + countdown to auto-suspend | ❓ |
| GET | `/users/pending-reactivation` **[NEW]** | it_head, admin | List `under_review` accounts | ❓ |

## Connectors (`/connectors`)

Supported types: `slack`, `jira`, `gdrive`, `vpn`, `gmail`, `gitlab`.

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/connectors` | manager+ | List configured connectors | ✅ |
| POST | `/connectors` | manager+ | Add connector config | ✅ |
| PUT | `/connectors/{id}` | manager+ | Update connector | ✅ |
| DELETE | `/connectors/{id}` | manager+ | Remove connector | ✅ |

## Reports (`/reports`) **[NEW]**

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| GET | `/reports/incidents/pdf?days=30` | manager+ | PDF of incidents in window | ❓ |
| GET | `/reports/alerts/pdf?days=7` | manager+ | PDF of dispatched alerts | ❓ |
| GET | `/reports/risk-summary/pdf` | manager+ | PDF - open HIGH/CRITICAL alerts by user | ❓ |
| GET | `/reports/audit/csv?days=30` | manager+ | Full audit trail CSV export | ❓ |

## Retrain (`/retrain`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| (unspecified) | `/retrain/*` | - | ML model retraining trigger | ❓ Schema and route list not yet verified - read `retrain.py` |

## Agent (`/agent`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| (unspecified) | `/agent/*` | - | Electron agent management/provisioning | ❓ Schema and route list not yet verified - read `agent.py` |

## USB (`/usb`)

| Method | Path | Min role | Purpose | Status |
|--------|------|----------|---------|--------|
| (unspecified) | `/usb/*` | - | USB activity events from Electron agent | ❓ |

---

## Summary of Open Gaps

| Gap | Why it matters |
|-----|-----------------|
| `[SCHEMA UNVERIFIED]` / ❓ rows above | Route list is inferred from file names and changelog prose, not from reading the route decorators directly - exact paths/methods/roles need confirmation against `backend/app/api/v1/endpoints/*.py` |
| B1, B4, B5 | Active bugs affecting incident export, storage download URLs, and risk score integrity - see `docs/KNOWN_ISSUES.md` |
| Role model | `manager` / `team_lead` roles referenced here may have been superseded by the `it_head` rename - see `API_OVERVIEW.md` §4 |

---

*Last updated: 2026-12-03*
