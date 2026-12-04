# BTI Platform - Data Privacy

The platform's core function is behavioral monitoring of employees for insider-threat detection.
That function is inherently privacy-sensitive: it is, by design, watching how people work. This
document states what is collected, where it lives, and known gaps - it does not repeat the ML
pipeline mechanics already covered in `CLAUDE.md` Section 10 and `docs/ARCHITECTURE.md`.

---

## 1. What Is Collected

Thirteen behavioral features per monitored user, gathered hourly by the Electron agent (or via
connector ingestion), feeding the anomaly/risk pipeline:

| Feature | What it reveals about a person |
|---------|----------------------------------|
| `login_count`, `logoff_count` | Work pattern / session frequency |
| `after_hours_logins`, `after_hrs_ratio` | When someone works outside normal hours |
| `file_ops_count`, `exe_file_count` | What they do with files and programs on their machine |
| `http_count`, `unique_urls` | Browsing activity volume and breadth |
| `device_events` | USB / removable device usage |
| `emails_sent`, `emails_after_hours`, `avg_attachments` | Email usage patterns, including after-hours communication and attachment behavior |
| `session_ratio` | Proportion of active vs. idle session time |

Individually these look like routine telemetry; in aggregate, and tied to a named user over a
14-day rolling baseline, they constitute a fairly complete behavioral profile of a person's
working habits. This is the intended function of the system (insider-threat detection cannot work
without it), but it means the platform itself is a high-value target and a compliance-relevant
system wherever it is deployed against real employees rather than the CERT synthetic dataset.

---

## 2. Where the Data Lives

Per architectural decision D2 (`docs/DECISIONS.md`), all infrastructure is self-hosted via Docker
Compose - there is no third-party cloud processor in the data path by design:

| Store | Contents |
|-------|----------|
| PostgreSQL + TimescaleDB | Raw and normalized events, baselines, anomaly/risk scores, alerts, incidents, audit log, asset registry - effectively the full behavioral history per user |
| MinIO (evidence vault, M9) | Uploaded files associated with incidents/investigations |
| Redis | JWT session cache, vault-access TOTP sessions, rate-limit/lockout counters - short-lived, not a long-term store |

No data is sent to an external SaaS or cloud ML provider; the XGBoost/LSTM/Isolation Forest
models run inside the `bti_worker` container against locally-stored data.

---

## 3. Known Gaps

| Gap | Detail | Status |
|-----|--------|--------|
| No formal data retention policy | There is no documented retention period, deletion schedule, or anonymization process for behavioral telemetry, baselines, or audit records. Data appears to accumulate indefinitely in PostgreSQL. | Open - not addressed anywhere in current docs or code as far as this review found |
| No documented subject-access or erasure process | No endpoint or procedure exists for a monitored employee to request their own data or its deletion. | Open |
| No explicit consent/notice mechanism for human users | The Electron agent has a `consent.html` screen (file-watch consent for M9 backup), but there is no equivalent documented notice for the broader 13-feature behavioral monitoring itself. | Open - worth clarifying with the owner whether this exists elsewhere (e.g., an employment policy outside the codebase) |

These gaps do not block the FYP's technical demonstration goals but would need to be addressed
before any deployment against real, non-synthetic employee data.

---

## 4. Credential Hygiene Finding - OAuth Client Secret in the Repo Tree

A Google OAuth client-secret JSON file (the kind downloaded from Google Cloud Console for a
desktop/web OAuth client) is currently present as a loose file in the outer project directory
(sibling to `bti-platform/`, not inside it). This is a real finding, independent of the behavioral
telemetry discussion above:

- **Risk:** if that directory is ever committed to a shared or public Git history, the client
  secret is exposed. Even in a private repo, it is a credential sitting outside any secret
  manager or `.gitignore`-covered path.
- **Recommended action:**
  1. Confirm whether it has already been committed to Git history (`git log --all --
     <filename>`); if so, treat the credential as compromised regardless of removal.
  2. Remove the file from the working tree (or move it outside the repository entirely) and add
     its pattern (e.g. `client_secret_*.json`) to `.gitignore`.
  3. Rotate the credential in Google Cloud Console once it is no longer needed in its current
     form, out of caution.
- This document intentionally does not reproduce the file's contents, exact filename, or any
  embedded identifier beyond what is needed to describe the finding.

---

*Last updated: 2026-12-03*
