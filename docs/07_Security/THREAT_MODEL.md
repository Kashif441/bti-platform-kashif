# BTI Platform - Threat Model

A lightweight asset/threat/mitigation view of the platform. This is not a formal STRIDE audit; it
is a working list of the threats the current design and known bugs actually expose, cross-
referenced to `docs/KNOWN_ISSUES.md`, `docs/SECRET_MANAGEMENT.md`, and `docs/MODEL_EVALUATION.md`
rather than repeating their detail.

---

## 1. Forged JWT via Insecure Default Secret

- **Asset:** every authenticated session and every role-gated endpoint
- **Threat:** if `JWT_SECRET_KEY` is left unset in any environment, the app starts with the
  publicly-known default `"changeme"` (Bug **B3**). Anyone who knows this can mint a valid JWT for
  any user/role without ever authenticating.
- **Likelihood:** high in any environment where `.env` setup is skipped or misconfigured - this is
  an easy step to miss, not an exotic attack
- **Mitigation today:** none - the default is live
- **Required mitigation:** make the Pydantic Settings field required with no default, so the app
  fails to start rather than start compromised (tracked as SR11 in
  `docs/07_Security/SECURITY_REQUIREMENTS.md`)

## 2. CORS/Credential Misconfiguration

- **Asset:** browser-based sessions (cookies/credentialed fetches) against the API
- **Threat:** `allow_origins=["*"]` combined with `allow_credentials=True` (Bug **B2**) is an
  invalid combination per the browser CORS spec. Depending on how a given browser or proxy
  resolves that conflict, this can either break legitimate cross-origin auth or - more
  dangerously in some configurations - open the door to cross-site credentialed requests the
  policy was supposed to block.
- **Likelihood:** certain to misbehave in any non-localhost deployment
- **Mitigation today:** none - current config is live
- **Required mitigation:** explicit origin allowlist via `CORS_ORIGINS` (SR10)

## 3. Agent Token Theft

- **Asset:** the Electron agent's bearer token, used to authenticate ingestion traffic
- **Threat:** an attacker who gains filesystem access to a monitored endpoint could read
  `agent-config.json` and reuse the token to impersonate that agent (inject fake telemetry, or
  simply exfiltrate the token).
- **Mitigation today:** the server never stores the plaintext - only an HMAC-SHA256 digest keyed
  by `DB_HMAC_SECRET` (see `docs/SECRET_MANAGEMENT.md`). This limits the *database compromise*
  blast radius (a DB dump alone doesn't yield usable tokens) but does **not** protect the token at
  rest on the endpoint itself - a locally-compromised machine still exposes its own agent's
  plaintext token. No token-rotation-on-suspicion workflow is documented beyond full
  re-provisioning.
- **Residual risk:** endpoint compromise still yields a usable, un-rotatable-in-place credential

## 4. Vault Access Abuse via a Compromised Employee Session

- **Asset:** the MinIO-backed file evidence vault (M9)
- **Threat:** an attacker who steals an employee's logged-in session attempts to pull files from
  the vault.
- **Mitigation today:** vault access requires its own, separate TOTP-gated session (not reused
  from login), time-boxed to 10 minutes and refreshed only on activity; 3 failed TOTP attempts
  locks the vault for 15 minutes and alerts an admin; every vault open/download is logged
  (`VAULT_OPENED`, `VAULT_FILE_DOWNLOADED`) and the employee is emailed when their vault is
  accessed. This meaningfully raises the bar above a stolen session cookie alone, but does not
  protect against a fully compromised endpoint where the attacker can also intercept the TOTP
  prompt itself.

## 5. Insider Threat Against the Platform Itself

- **Asset:** the platform's own elevated accounts (analyst, IT Head, admin)
- **Threat:** the system is built to catch employee misuse, but an analyst or admin misusing their
  *own* platform access (e.g. quietly reviewing a specific person's data for non-work reasons, or
  suppressing an alert about themselves or an ally) is not something the ML pipeline watches for -
  only the audit log would show it, after the fact.
- **Mitigation today:** every pipeline decision and analyst action writes an insert-only
  `AuditLog` entry with a per-record SHA-256 hash of `(id, actor, created_at)`.
- **Gap:** the per-record hash proves a single record wasn't altered *if someone checks it against
  recomputation*, but there is **no hash-chaining between records** (each hash is independent, not
  derived from the previous record's hash). This means a direct database write that deletes or
  edits a record and its hash together would not be detectable purely from the audit table itself
  - there's no chain to break. Detecting that kind of tampering today would require an external,
  independently-stored copy of the log (e.g. periodic export), which is not currently part of the
  design.

## 6. The ML Pipeline's Own Detection Weakness as a Threat-Model Item

- **Asset:** the anomaly/risk scoring pipeline's ability to actually flag a real insider
- **Threat:** this is a threat to the system's core promise, not to its infrastructure. As
  documented in `docs/MODEL_EVALUATION.md`, both the LSTM Autoencoder and Isolation Forest are
  trained against extreme class imbalance and - at their current operating thresholds - have very
  low recall (Isolation Forest in particular caught **zero** true positives in its evaluated test
  run despite a high ROC-AUC). XGBoost performs comparatively better but still misses roughly half
  of labeled insider events in evaluation.
- **Implication:** a real attacker whose behavior resembles the majority of missed cases in
  evaluation may simply not register as anomalous at all - the dashboard would show calm, not risk.
  This is not a bug to "fix" with a one-line change; it is an inherent limitation of training on
  heavily imbalanced data, and should be stated plainly to anyone relying on this system as a
  primary detection control rather than one signal among several.

---

## Summary Table

| # | Threat | Severity | Mitigated? |
|---|--------|----------|------------|
| 1 | Forged JWT via `changeme` default | Critical | No - open (B3) |
| 2 | CORS/credential misconfiguration | Critical | No - open (B2) |
| 3 | Agent token theft (endpoint-side) | High | Partial - DB-side only |
| 4 | Vault access abuse via stolen session | Medium | Yes - TOTP-gated, logged |
| 5 | Insider misuse of platform access itself | Medium | Partial - audit log, no chaining |
| 6 | Low-recall ML pipeline missing real threats | High (to mission, not infra) | No - inherent model limitation |

---

*Last updated: 2026-12-03*
