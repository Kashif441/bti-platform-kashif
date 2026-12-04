# BTI Platform - Business Rules

These are the hard-coded thresholds and policy constants actually implemented in the
codebase, as recorded in `CLAUDE.md`, `docs/ARCHITECTURE.md`, and
`docs/BTI_Platform_Fixes_Report.md`/changelog. Treat this file as the single place to
look up "what number does the system actually use" - cross-reference the source file
before changing any of these.

## BR-01 - Risk Band Thresholds

| Band | Range |
|------|-------|
| LOW | R < 0.30 |
| MEDIUM | 0.30 ≤ R < 0.60 |
| HIGH | 0.60 ≤ R < 0.85 |
| CRITICAL | R ≥ 0.85 |

Source: `risk_engine.py`, documented in `docs/ARCHITECTURE.md` Section 4.

## BR-02 - Risk Signal Fusion Weights

```
R_raw = 0.40 × Signal A (ML anomaly) + 0.35 × Signal B (baseline deviation)
      + 0.15 × Signal C (context)    + 0.10 × Signal D (asset tier)
R = sigmoid(R_raw)
```

Admin-tunable via `PUT /risk/weights` (must sum to 1.0), but resets to these defaults on
backend restart - see NFR-019 in `NON_FUNCTIONAL_REQUIREMENTS.md`.

## BR-03 - ML Signal A Fusion

```
A = 0.9 × LSTM reconstruction-error score + 0.1 × XGBoost probability
```
when the user has ≥10 days of history; otherwise `A = XGBoost probability` alone (LSTM
requires a 10-day sequence window).

## BR-04 - Asset Tier → Signal D Values

| Tier | Label | D value |
|------|-------|---------|
| TIER1 | Critical | 1.0 |
| TIER2 | Confidential | 0.75 |
| TIER3 | Internal | 0.50 (also the default for unmatched/unknown assets) |
| TIER4 | Public | 0.25 |
| None | - | 0.0 |

Note: at last audit, `risk_engine.py` was missing the TIER4 key and fell back to 0.50
instead of 0.25 for Public-tier assets - see FR-012 gap in
`FUNCTIONAL_REQUIREMENTS.md`.

## BR-05 - Signal C Context Indicators (rule-based, additive, capped at 1.0)

| Condition | Contribution |
|-----------|--------------|
| `after_hrs_ratio > 0.5` | +0.3 |
| `device_events > 0` | +0.2 |
| `exe_file_count > 10` | +0.2 |
| `emails_after_hours > 5` | +0.3 |

## BR-06 - Login Lockout

5 consecutive failed login attempts → account locked for 15 minutes. Tracked per user
via `login_fail_count` / `login_locked_until`.

## BR-07 - Vault TOTP Lockout

3 consecutive failed TOTP codes at vault access → vault locked for 15 minutes
(`VAULT_TOTP_FAIL_LIMIT = 3`, `VAULT_LOCK_MINUTES = 15`); the admin is notified on
lockout. A successful vault session lasts 10 minutes of inactivity before requiring
re-authentication.

## BR-08 - Auto-Suspension Windows

| Phase | Window | Action |
|-------|--------|--------|
| Phase 1 (alert) | `AUTO_SUSPEND_ALERT_MINUTES = 10` | Email all IT Heads a "Suspend Now" link; log `SUSPENSION_ALERT_SENT` |
| Phase 2 (hard suspend) | `AUTO_SUSPEND_MINUTES = 30` | Auto-suspend the user (`account_status = suspended`); log `USER_AUTO_SUSPENDED_ALERT` |

Triggered off a sustained open HIGH/CRITICAL incident; checked by the 60-second
scheduler loop.

## BR-09 - Heartbeat Monitor Windows

| Stage | Window | Action |
|-------|--------|--------|
| Stage 1 (grace) | `HEARTBEAT_GRACE_MINUTES = 30` | Alert IT Head + Admin; log `HEARTBEAT_MISSED` |
| Stage 2 (force) | `HEARTBEAT_FORCE_LOGOUT_MINUTES = 60` | Set `account_status = suspicious`; blacklist JWT in Redis for 30 minutes; log `USER_FORCE_LOGOUT_HEARTBEAT` |

Checked every 60 seconds by the alert escalation worker.

## BR-10 - Alert SLA / Escalation

Alerts not acknowledged within the configured SLA window are auto-escalated and
re-dispatched by the 60-second scheduler loop (`alert_escalation_worker.py`).
`DEMO_GUIDE.md` and the module comparison doc both cite a 10-minute escalation window
(`ALERT_ESCALATION_MINUTES`, default 10) - do not confuse this with the 30-minute
auto-suspend window in BR-08, which is a separate, longer-running escalation path for
sustained risk rather than a single unacknowledged alert.

## BR-11 - Password Complexity

Minimum 8, maximum 128 characters; must contain at least one uppercase letter, one
lowercase letter, one digit, and one special character. Enforced via a Pydantic
`field_validator` on `SetPasswordRequest`.

## BR-12 - TOTP Code Format

Exactly 6 digits, validated with the regex `^\d{6}$`, checked against a ±1 time-step
(30-second) window via `pyotp`.

## BR-13 - Account Status State Machine

```
pending_invite → pending_approval → active
active → suspended (manual, or automatic per BR-08)
active → suspicious (automatic per BR-09)
suspended / suspicious → under_review (via security-question challenge)
under_review → active (IT Head/Admin reactivation only - never automatic)
pending_approval → pending_invite (on admin rejection)
```

No path lets a user move themselves from `suspended`/`suspicious` directly back to
`active` - a human decision (IT Head or Admin) is always required.

## BR-14 - Role Hierarchy (RBAC)

```
employee < analyst < team_lead < manager < it_head < admin
```

Each role inherits the screens/endpoints of every role below it, enforced server-side
via `require_roles()` dependencies - not just hidden in the frontend. `it_head` was
renamed from `hod` (migration `016_security_improvements.py`); both terms refer to the
same role in historical documents.

## BR-15 - Audit Immutability

Every audit row is INSERT-only; the system never issues UPDATE or DELETE against
`audit_logs`. Each row's SHA-256 hash is derived from `(id, actor, created_at)`.

## BR-16 - Agent Token Validation

Agent tokens are never stored in plaintext. Each incoming token is hashed with
HMAC-SHA256 using `DB_HMAC_SECRET` and compared against the stored digest
(see `docs/SECRET_MANAGEMENT.md`); the plaintext token value is shown to the
provisioning user exactly once.

---

*Last updated: 2026-12-03*
