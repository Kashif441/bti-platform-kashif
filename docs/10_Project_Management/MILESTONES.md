# BTI Platform - Milestones

This timeline is built strictly from dated evidence found in the project's own documentation
(`docs/DECISIONS.md`, `docs/module-implementation-comparison.md`, the project-root
`CHANGELOG.md`, `CLAUDE.md`, and this `docs/` tree). Where no date is evidenced, this document
says so explicitly rather than inventing one - consistent with the `[UNVERIFIED]` convention
used elsewhere in the project's docs.

---

## Confirmed timeline

| Date | Milestone | Evidence |
|------|-----------|----------|
| Pre-sprint (exact date not evidenced) | Core architectural decisions approved: ML model selection (XGBoost + LSTM Autoencoder + Isolation Forest), self-hosted Docker Compose infrastructure, PostgreSQL + TimescaleDB, React 19 + Vite 8 frontend stack, CERT r4.2 dataset for training, asynchronous RabbitMQ pipeline | `docs/DECISIONS.md` D1–D6, all dated "Pre-sprint" |
| **2026-10-03** | Proposal-vs-implementation audit completed across all nine modules (M1–M9), confirming most modules fully implemented with specific, itemized gaps (e.g. missing Tier 4 asset sensitivity, risk weights not persisted across restarts) | `docs/module-implementation-comparison.md` |
| **2026-10-08** | Supervisor meeting held; drove the security-hardening work implemented two days later | project-root `CHANGELOG.md` header |
| **2026-10-10** | Security-hardening release: role rename `hod` → `it_head`, full account lifecycle (`pending_invite` / `pending_approval` / `active` / `suspended` / `under_review` / `suspicious`), invite + admin-approval flow, TOTP/MFA via Google Authenticator, security-question identity challenge, auto-suspension worker (10-minute IT Head alert window, 30-minute SLA), heartbeat monitoring, strict Pydantic input validation, PDF/CSV report generation (`reports.py`) | project-root `CHANGELOG.md` |
| **2026-11-16** | Governance and documentation baseline established: `CLAUDE.md` created/updated, `docs/DECISIONS.md` (D7), `docs/ARCHITECTURE.md`, `docs/API_DOCUMENTATION.md`, `docs/DEVELOPMENT_STATUS.md`, `docs/KNOWN_ISSUES.md`, `docs/PROJECT_LOG.md` all created from direct source-code audit. Known bugs B1–B6 identified and recorded. | `docs/DECISIONS.md` D7, `CLAUDE.md` Section 17 |
| **2026-12-03** | `docs/MODEL_EVALUATION.md` and `docs/SECRET_MANAGEMENT.md` compiled from ML notebook outputs and the `DB_HMAC_SECRET` design respectively; comprehensive `docs/` documentation tree (this folder and its siblings) authored | `docs/MODEL_EVALUATION.md` header, this document's own creation date |

---

## Milestones that are real but undated

The following almost certainly happened, and happened *before* 2026-10-03 (since the audit on
that date already found most modules fully or partially implemented), but no document in this
project records a specific date for them. They are listed here as acknowledged gaps in the
record, not invented history:

- Initial selection and acquisition of the CERT Insider Threat Dataset r4.2 / r6.2.
- Initial training of the XGBoost, LSTM Autoencoder, and Isolation Forest models (see
  `docs/MODEL_EVALUATION.md` for the resulting metrics, which are themselves dated only by
  "last compiled: 2026-12-03" - the training runs that produced them are undated).
- Initial build-out of modules M1 through M9 and the Electron Agent to the point where the
  2026-10-03 audit could assess them as largely complete.
- Initial database schema design and the first several Alembic migrations (001 onward).
- Team branch assignment (`feature/moueed-m3-m4-m5`, `feature/kashif-auth-m1-m2`,
  `feature/hamza-m6-m7-m9`) - evidenced as a current fact in `CLAUDE.md`, but with no recorded
  date of when the assignment was made.

**Action for the team:** if an accurate record of these earlier dates matters for the FYP
write-up (defense document, Gantt chart, etc.), they should be reconstructed from `git log`
history and commit timestamps rather than from this documentation set, which only captures the
project from around October 2026 onward.

---

## Forward-looking milestones (not yet reached)

These are implied by open items in `docs/DEVELOPMENT_STATUS.md` and
`docs/module-implementation-comparison.md`, not committed dates:

- Verification of `backend/tests/` content (B6) - confirm which of the 17+ test files contain
  real assertions.
- Resolution of open bugs B1 (PDF export crash), B2 (CORS misconfiguration), B3 (insecure JWT
  default), B4 (hardcoded MinIO localhost URL), B5 (synthetic risk data fallback).
- Persistence of tuned risk-engine weights to a database table (currently in-memory only).
- FYP defense / final submission - no date found in the available documentation.

---

*Last updated: 2026-12-03*
