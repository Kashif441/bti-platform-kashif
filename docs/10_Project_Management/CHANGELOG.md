# BTI Platform - Structured Changelog

Format loosely follows [Keep a Changelog](https://keepachangelog.com/). This is a structured,
dated index of project-level changes. For full prose detail on the largest entry (the
2026-10-10 security hardening), see the narrative changelog at the project root:
`bti-platform/CHANGELOG.md`. This file summarizes and links rather than duplicates that detail.

---

## [Unreleased]

### Known issues carried forward
See `docs/KNOWN_ISSUES.md` for full detail - B1 (PDF export crash), B2 (CORS misconfiguration),
B3 (insecure JWT default), B4 (hardcoded MinIO localhost URL), B5 (synthetic risk data fallback),
B6 (unverified test suite content).

---

## 2026-12-03

### Added
- `docs/MODEL_EVALUATION.md` - confusion matrices and metrics for XGBoost, LSTM Autoencoder, and
  Isolation Forest, compiled from saved ML notebook outputs.
- `docs/SECRET_MANAGEMENT.md` - operational guide for `DB_HMAC_SECRET` (generation, storage,
  rotation consequences, migration 024 coordination).
- Comprehensive `docs/` documentation tree (Project Overview, Requirements, System Design, API
  Documentation, Development, Testing, Security, Deployment & Operations, User Documentation,
  Project Management - this folder).

---

## 2026-11-16

### Added
- `CLAUDE.md` - permanent project memory, governance rules, mandatory development workflow,
  FYP protection rules.
- `docs/DECISIONS.md` - architectural decision log (D1–D7).
- `docs/ARCHITECTURE.md`, `docs/API_DOCUMENTATION.md`, `docs/DEVELOPMENT_STATUS.md`,
  `docs/KNOWN_ISSUES.md`, `docs/PROJECT_LOG.md`.

### Identified (not fixed)
- Six open bugs (B1–B6) found via direct source-code audit and recorded in
  `docs/KNOWN_ISSUES.md`.
- Documentation inconsistencies corrected: migration count (001–015 → actually 001–020 at the
  time), frontend page count (14 → actually 20+), TOTP/MFA, Retrain, and Reports features were
  previously undocumented despite existing in code. See `CLAUDE.md` Section 17.

---

## 2026-10-10 - Security hardening

Full detail in the project-root `bti-platform/CHANGELOG.md`. Summary:

### Added
- Account lifecycle (`pending_invite`, `pending_approval`, `active`, `suspended`,
  `under_review`, `suspicious`) with invite + admin-approval flow.
- TOTP/MFA via Google Authenticator (`totp_service.py`, `TotpSetup.jsx`), vault-access TOTP
  gating for employees.
- Security-question identity challenge for suspended/suspicious accounts.
- Auto-suspension worker (10-minute IT Head alert window, 30-minute SLA auto-suspend).
- Heartbeat monitoring (30-minute alert grace, 60-minute forced logout).
- Centralized SMTP email service for all account-lifecycle notifications.
- Strict Pydantic field-level input validation across auth and user endpoints.
- PDF/CSV report generation (`reports.py`, `Reports.jsx`) - four report types.
- Electron Agent system tray (minimize-to-tray instead of quit-on-close).

### Changed
- Role renamed: `hod` → `it_head`, across backend enum, migration, and all frontend role logic.

---

## 2026-10-03 - Proposal vs. implementation audit

### Verified
- All nine proposed modules (M1–M9) audited against the original FYP proposal. Result recorded
  in `docs/module-implementation-comparison.md`: all modules fully or substantially implemented;
  itemized gaps recorded (asset tier count and D-score values, risk-weight persistence,
  department-mapping fallback, AWS S3 vs. MinIO substitution).

### Added (beyond original proposal scope)
- MITRE ATT&CK TTP mapping, XGBoost as a third ML model, PDF forensic incident export, storage
  recovery-request workflow, Electron USB device monitor, Gmail connector, analyst
  true-positive/false-positive feedback loop, NLP threat hunting (M5.1), auto-suspension worker.

---

## Pre-sprint - Foundational decisions

Exact date not evidenced in the project record (see `MILESTONES.md` for a discussion of this
gap). Recorded in `docs/DECISIONS.md` D1–D6:

- ML model selection: XGBoost + LSTM Autoencoder + Isolation Forest.
- Self-hosted infrastructure via Docker Compose (no cloud dependency).
- PostgreSQL 15 + TimescaleDB for time-series behavioral data.
- React 19 + Vite 8 + Tailwind CSS 3 + React Router 7 frontend stack.
- CERT Insider Threat Dataset v4.2 selected for ML training.
- Asynchronous ML pipeline via RabbitMQ, decoupled from the HTTP request path.

---

*Last updated: 2026-12-03*
