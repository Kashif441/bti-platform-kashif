# BTI Platform - UI/UX Design

Role-gated page inventory and the design intent behind the platform's key UX
decisions. For the route-to-component mapping and auth flow, see `../ARCHITECTURE.md`
§5–6; for the component breakdown, see `COMPONENT_DESIGN.md` §2.

---

## 1. Page Inventory

| Page | File | Minimum Role | Notes |
|------|------|--------------|-------|
| Landing | `Landing.jsx` | Public | Marketing/entry page |
| Login | `Login.jsx` | Public | Detects `requires_totp`, `security_questions_set`, and `403 SECURITY_CHALLENGE:` responses and redirects accordingly |
| Set Password | `SetPassword.jsx` | Public (invite-token-gated) | First-time setup after an IT Head invite |
| Set Security Questions | `SetSecurityQuestions.jsx` | Post-login, first-time | Picks 3 of a preset list; required before reaching the dashboard |
| TOTP Setup | `TotpSetup.jsx` | Post-login, first-time | QR enrollment via `qrcode` package |
| Security Challenge | `SecurityChallenge.jsx` | Public (suspended-user-gated) | Identity re-verification path for a suspended/suspicious account |
| Reset TOTP | `ResetTotp.jsx` | Post-login | MFA re-enrollment |
| Dashboard | `Dashboard.jsx` | analyst | Risk scores, anomaly timeline, system health |
| Alerts | `Alerts.jsx` | analyst | Alert list, acknowledgement, manual escalation |
| Incidents | `Incidents.jsx` | analyst | SOC case list |
| Incident Detail | `IncidentDetail.jsx` | analyst | MITRE TTPs, PDF export (export currently broken - bug B1) |
| Hunt | `Hunt.jsx` | analyst | NLP threat-hunting query interface |
| Storage | `Storage.jsx` | all | TOTP-gated vault for employees (see §2) |
| File Scan History | `FileScanHistory.jsx` | all | Purpose/depth not fully verified - see `docs/KNOWN_ISSUES.md` |
| Heatmap | `Heatmap.jsx` | team_lead | Department-level risk heatmap |
| Assets | `Assets.jsx` | manager | Crown Jewel asset registry CRUD |
| Connectors | `Connectors.jsx` | manager | Third-party integration config |
| Audit | `Audit.jsx` | manager | Immutable audit trail viewer |
| Reports | `Reports.jsx` | manager | PDF/CSV report generation (incidents, alerts, risk summary, audit export) |
| Settings | `Settings.jsx` | it_head (formerly `hod`) | Platform-level settings |
| User Profile | `UserProfile.jsx` | all | Personal profile, own risk/behavior view |
| User Management | `UserManagement.jsx` (under `manage/`) | admin | Full user CRUD, invite/approval/suspension/reactivation panels (see §2) |
| Agent Download | `AgentDownload.jsx` | - | Depth/role gating not fully verified |

---

## 2. Design Intent Behind Key UX Decisions

### TOTP vault modal gates employee vault access
`Storage.jsx` shows a `TotpModal` before revealing vault content to employees, and
redirects to `/setup-totp` if TOTP isn't configured yet. This exists because the
file evidence vault is the one part of the platform an `employee`-role user can
reach at all - a second authentication factor at the point of file access, on top
of the login-time JWT, was the deliberate response to that being the widest-exposure
surface for the lowest-privileged role. Opening the vault also fires an email
notification and an `AuditLog` entry (`VAULT_OPENED`), so access is never silent.

### Live countdown panel for pending auto-suspensions
`UserManagement.jsx` shows a per-second countdown timer (turning red under 2 minutes)
for users with an open HIGH/CRITICAL incident heading toward auto-suspension, with a
one-click "Suspend Now" button. The intent is to put the SLA clock directly in front
of the IT Head rather than relying on them to check email - the panel only renders
when there's something actually pending, and polls every 30s so it stays current
without the IT Head needing to refresh.

### Pending-approval / reactivation panels for IT Head
The invite → set-password → admin-approval flow, and the security-challenge →
under-review → IT-Head-reactivation flow, both surface as dedicated panels in
`UserManagement.jsx` rather than being folded into a generic user list. This keeps
the two distinct "someone is waiting on you" states (a new hire waiting on approval,
a previously-suspended user who passed identity verification waiting on
reactivation) visually separate from steady-state user administration, since they
represent time-sensitive actions rather than routine edits.

### SHAP waterfall chart as the core explainability surface
`SHAPWaterfallChart.jsx` / `SHAPChart.jsx` are the platform's answer to "why was this
user flagged?" - every alert and incident view that shows a risk score pairs it with
this chart rather than a raw numeric SHAP table. The design goal (consistent with
Decision D1 and Module M5 in `docs/DECISIONS.md` / `docs/module-implementation-comparison.md`)
is that a non-ML-expert SOC analyst can look at the waterfall and immediately see which
behavioral features (e.g. after-hours logins, unusual file-access counts) pushed the
score up or down, rather than having to trust an opaque model output.

### Backend enforces what the UI merely hides
Role-gated routing in `App.jsx` and the filtered nav in `Sidebar.jsx` are a UX
convenience, not a security boundary - every page's minimum role above is mirrored
by a `require_roles()` check on the corresponding backend endpoint. `DEMO_GUIDE.md`
Step 10 explicitly demonstrates this: an employee JWT gets `403` from
`/incidents` and `/alerts` even when called directly against the API, bypassing the
frontend entirely.

---

*Last updated: 2026-12-03*
