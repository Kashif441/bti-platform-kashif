# BTI Platform - User Stories

Grouped by role, in the `employee < analyst < team_lead < manager < it_head < admin`
hierarchy. Each story references the real screen/endpoint that implements it.

## Employee

- As an employee, I want to log in with my email and password and complete TOTP/security
  question setup on first login, so that my account is protected even though I have the
  most restricted access level.
- As an employee, I want to be redirected straight to Storage after login, so that I only
  ever see the vault I'm authorized to use (`/storage`, enforced by `PrivateRoute`).
- As an employee, I want my vault file access gated by a fresh TOTP code, so that even if
  my session is hijacked, my backed-up files aren't exposed without the second factor
  (`TotpModal` in `Storage.jsx`, `POST /storage/vault-access`).
- As an employee, I want to see my own file scan history, so that I know which files the
  endpoint agent has already scanned and backed up (`FileScanHistory.jsx`).
- As an employee, I want to download and install the endpoint agent myself, so that my
  machine starts contributing behavioral telemetry (`AgentDownload.jsx`).
- As an employee who has been suspended, I want to answer my security questions to
  request reactivation, so that I'm not permanently locked out without recourse
  (`/security-challenge` → `under_review`).

## Analyst

- As an analyst, I want a dashboard showing live risk scores and anomaly timelines for
  all monitored users, so that I can triage who needs attention first (`Dashboard.jsx`).
- As an analyst, I want to see a SHAP waterfall chart for any user's risk score, so that
  I can understand *why* the system flagged them instead of trusting a black-box number
  (`SHAPWaterfallChart.jsx`).
- As an analyst, I want a list of all dispatched alerts with severity and channel status,
  so that I can see what's been sent and what's awaiting acknowledgement (`Alerts.jsx`).
- As an analyst, I want to acknowledge an alert, so that its SLA escalation timer stops
  and I'm recorded as the owner (`PUT /alerts/{id}/acknowledge`).
- As an analyst, I want to escalate an alert manually, so that I can override severity
  when I judge the situation is worse than the model scored it
  (`POST /alerts/{id}/escalate`).
- As an analyst, I want to open a SOC incident case for a high-risk user, so that
  investigation notes and status live in one place (`Incidents.jsx`, `IncidentDetail.jsx`).
- As an analyst, I want to run a natural-language hunt query like "who accessed payroll
  files after hours last week", so that I don't need to write SQL to investigate
  (`Hunt.jsx`, `POST /hunt/query`).
- As an analyst, I want to mark a detection as a true or false positive, so that the
  feedback loop can eventually improve model tuning (`POST /anomaly/feedback`).

## Team Lead

- As a team lead, I want everything an analyst sees, plus the departmental risk heatmap,
  so that I can spot which team is trending risky without reading individual cases
  (`Heatmap.jsx`, `GET /heatmap/departments`).
- As a team lead, I want a 7-day trend per department, so that I can tell a one-off spike
  from a sustained pattern (`GET /heatmap/departments/{dept}/trend`).

## Manager

- As a manager, I want everything a team lead sees, plus the Crown Jewel asset registry,
  so that I can see which systems are tagged as most sensitive (`Assets.jsx`).
- As a manager, I want to register and re-tier assets, so that the risk engine's Signal D
  reflects current business reality (`POST /assets`, `PUT /assets/{id}`).
- As a manager, I want to configure third-party connectors (VPN, GitLab, Google Drive,
  Jira, Slack, Gmail), so that telemetry keeps flowing from the tools my team actually
  uses (`Connectors.jsx`).
- As a manager, I want to browse the immutable audit trail, so that I can answer
  compliance questions about who did what and when (`Audit.jsx`).
- As a manager, I want to download PDF/CSV reports (incidents, alerts, risk summary,
  audit), so that I can bring evidence to a compliance review without querying the
  database myself (`Reports.jsx`, `GET /reports/*`).

## IT Head (`it_head`, formerly `hod`)

- As an IT Head, I want to create new user invites, so that only I (or Admin) control
  who gets onboarded onto the platform (`POST /users`, restricted to `it_head`+`admin`).
- As an IT Head, I want to see a live countdown of users approaching auto-suspension due
  to sustained CRITICAL risk, so that I have a window to intervene before the system acts
  automatically (`GET /users/pending-suspension`, countdown panel in
  `UserManagement.jsx`).
- As an IT Head, I want a "Suspend Now" button, so that I can act immediately instead of
  waiting for the automatic 30-minute window.
- As an IT Head, I want to see and act on reactivation requests from users who passed the
  security-question challenge, so that legitimate users aren't stuck `under_review`
  indefinitely (`GET /users/pending-reactivation`, `POST /auth/reactivate-user`).
- As an IT Head, I want access to Settings alongside Admin, so that platform-level
  configuration isn't gated behind a single person.

## Admin

- As an admin, I want everything an IT Head sees, plus full user management (edit role,
  delete account), so that I have ultimate control over the user base
  (`UserManagement.jsx`, `PUT /users/{id}`, `DELETE /users/{id}`).
- As an admin, I want to approve or reject pending-approval accounts after a user has set
  their password, so that no account becomes active without a second person's review
  (`POST /auth/approve-user`, `POST /auth/reject-user`).
- As an admin, I want to tune the risk-fusion weights (α/β/γ/δ), so that I can calibrate
  sensitivity for my organization without a code change (`PUT /risk/weights`) - knowing
  that this currently resets on backend restart (see NFR-019).

---

*Last updated: 2026-12-03*
