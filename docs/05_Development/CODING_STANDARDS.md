# BTI Platform - Coding Standards

This file documents the conventions actually observed in the BTI Platform codebase, plus a
short list of baseline rules the team has agreed to follow. It is descriptive first,
prescriptive second - it does not invent a style guide beyond what the code already does.

---

## 1. Backend (Python 3.11, FastAPI)

### Observed conventions

| Area | Convention | Example |
|------|-----------|---------|
| Route files | One file per resource/module under `app/api/v1/endpoints/`, named after the resource | `risk.py`, `alerts.py`, `incidents.py`, `storage.py` |
| Service layer | Business logic lives in `app/services/`, separate from route handlers | `risk_engine.py`, `alert_dispatcher.py`, `baseline_service.py` |
| ML inference | Each model gets its own service module, loaded once at startup (`main.py` lifespan) | `xgboost_service.py`, `lstm_service.py`, `isolation_forest_service.py` |
| Request/response validation | Pydantic models at the API boundary (request bodies, response schemas) | `SetPasswordRequest`, `VerifyTotpRequest` in `auth.py` |
| Database access | SQLAlchemy models under `app/models/`, one file per table/entity | `user.py`, `risk.py`, `alert.py`, `audit.py` |
| Migrations | Alembic, sequential numeric prefixes, one migration per logical change | `016_security_improvements.py`, `020_agent_tokens.py` |
| Config | Centralized Pydantic `Settings` in `app/core/config.py`, env-var backed | `JWT_SECRET_KEY`, `AUTO_SUSPEND_ALERT_MINUTES` |
| Auth/security primitives | Isolated in `app/core/security.py` (JWT) and `app/services/totp_service.py` (MFA) | - |
| Tests | One test file per feature/scenario under `backend/tests/`, pytest | `test_risk.py`, `test_token_hashing.py`, `test_zara_scenario.py` |

### Baseline rules

1. **No secrets in code.** Credentials, API keys, and signing secrets are read from environment
   variables via `app/core/config.py` only. Never hardcode a value that appears in
   `.env.example` as a placeholder (see Known Issue B3 - `JWT_SECRET_KEY` insecure default -
   for what happens when this rule is violated).
2. **Validate at the boundary.** Incoming request bodies are validated with Pydantic field
   constraints (`min_length`, `max_length`, `pattern`, `EmailStr`) in the endpoint's schema
   class, not with manual `if` checks inside the handler.
3. **Keep route handlers thin.** An endpoint function should authenticate, validate, call a
   service function, and return - the actual logic belongs in `app/services/`.
4. **One migration per change.** Do not hand-edit a previously-applied Alembic migration;
   create a new one with the next sequential number.
5. **ML artifacts are inference-only in the API layer.** Model files in `app/ml_artifacts/`
   are loaded once at startup; routes call the corresponding `*_service.py`, they never load
   or retrain a model inline.
6. **Role checks are explicit per endpoint.** Every protected route declares its minimum role
   (`analyst`, `team_lead`, `manager`, `hod`/`it_head`, `admin`) rather than relying on the
   frontend to hide the UI (the frontend route guard is a convenience, not a security
   boundary - see `docs/09_User_Documentation` and `DEMO_GUIDE.md` Step 10).

---

## 2. Frontend (React 19, Vite, Tailwind, React Router)

### Observed conventions

| Area | Convention | Example |
|------|-----------|---------|
| Routing | Single root router in `App.jsx`, route-to-role mapping declared alongside each route | public routes vs. `analyst+`/`manager+`/`admin` gated routes |
| Pages | One component per route under `src/pages/`, named for the page | `Dashboard.jsx`, `Alerts.jsx`, `Storage.jsx` |
| Management sub-pages | Admin/management-only pages grouped under `src/pages/manage/` | `UserManagement.jsx` |
| API access | A single Axios instance in `src/api/client.js` with request/response interceptors | attaches `Authorization: Bearer <token>`; 401 → redirect to `/login` |
| Charts | Recharts components, one per chart type, co-located with the page that uses them | `SHAPWaterfallChart.jsx`, `SHAPChart.jsx` |
| Styling | Tailwind utility classes; no separate CSS-in-JS system observed | - |

### Baseline rules

1. **One Axios instance.** All HTTP calls go through `src/api/client.js` so the auth
   interceptor and 401-redirect behavior stay consistent - do not instantiate a second
   Axios client in a page component.
2. **Route guards mirror backend roles.** When a route is gated to a role in `App.jsx`, the
   corresponding backend endpoint must enforce the same minimum role - the two are declared
   independently and must be kept in sync by whoever changes either side.
3. **No credentials or tokens in frontend source.** Build-time config (e.g. `VITE_API_URL`)
   is the only environment value baked into the frontend bundle.

---

## 3. Electron Agent (Node.js, Electron 28)

### Observed conventions

| Area | Convention | Example |
|------|-----------|---------|
| One concern per module | Each monitoring capability is its own file in the project root | `watcher.js` (filesystem), `usb-monitor.js` (USB), `browser-history.js`, `vpn-monitor.js` |
| Upload/queue separation | Upload logic and the persistent retry queue are separate modules | `uploader.js`, `scan-queue.js` |
| Feature extraction | CERT-feature computation isolated from collection | `feature-collector.js` |
| Auth | Agent token handling isolated in its own module | `auth-headers.js` |
| Tests | Scenario-named test scripts under `electron-agent/tests/`, run directly with `node` (no test framework harness observed) | `b7-uploader-retry-test.js`, `ti17-backup-failure-test.js` |

### Baseline rules

1. **Retry logic lives in `scan-queue.js` / `uploader.js`, not inline in collectors.** Feature
   collectors (`watcher.js`, `usb-monitor.js`, etc.) should report events; retry/backoff and
   persistence belong to the queue and uploader modules.
2. **The agent token is a digest server-side.** Never log, print, or persist the plaintext
   agent token outside the one-time provisioning step (see `docs/07_Security/SECURITY_REQUIREMENTS.md`
   and the existing `docs/SECRET_MANAGEMENT.md`).

---

## 4. Cross-cutting rules (all languages)

- **No destructive git operations** (force-push, `reset --hard`, branch deletion) without
  explicit owner instruction, per `CLAUDE.md` Section 1 (FYP Protection Rules).
- **Do not change the ML model selection** (XGBoost, LSTM Autoencoder, Isolation Forest) or
  the risk-fusion formula without owner approval - this is a core, high-reversal-cost
  architectural decision (`docs/DECISIONS.md`, D1).
- **Do not introduce paid or license-restricted dependencies.** The project targets SMEs and
  is built entirely on free/open-source infrastructure (Docker Compose, PostgreSQL, Redis,
  RabbitMQ, MinIO).
- Where a convention above is not yet consistently followed in the current code (for example,
  the `backend/tests/` content-depth noted as unverified in `docs/KNOWN_ISSUES.md`, item B6),
  treat the inconsistency as a known gap rather than the intended standard.

*Last updated: 2026-12-03*
