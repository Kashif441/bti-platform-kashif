# BTI Platform - Project Plan

This document describes how the BTI Platform Final Year Project (FYP) is organized, governed,
and staffed. It does not duplicate the architectural or technical decision record - see
`docs/DECISIONS.md` for that.

---

## 1. Project Identity

| Field | Value |
|-------|-------|
| **Project Name** | BTI Platform - Behavioral Threat Intelligence |
| **Type** | Final Year Project (FYP) - Academic |
| **Purpose** | SME-focused insider threat detection and response platform |
| **Main Branch** | `main` |

---

## 2. Team Structure and Module Ownership

The project is split into three parallel workstreams, each on its own feature branch. Module
numbers (M1–M9, M5.1) match the identifiers used throughout `docs/DEVELOPMENT_STATUS.md`,
`docs/module-implementation-comparison.md`, and `CLAUDE.md`.

| Member | Role | Branch | Modules Owned |
|--------|------|--------|---------------|
| **Abdul Moueed** | Owner | `feature/moueed-m3-m4-m5` | M3 - Anomaly Detection, M4 - Risk Engine, M5 - SHAP Explainability, M5.1 - NLP Threat Hunt |
| **Kashif** | Contributor | `feature/kashif-auth-m1-m2` | M1 - Ingestion, M2 - Behavioral Baseline, Authentication (JWT, TOTP/MFA, account lifecycle) |
| **Hamza** | Contributor | `feature/hamza-m6-m7-m9` | M6 - Alert Dispatch, M7 - Audit Trail, M9 - File Evidence Vault / Secure Storage |

Modules without a single named owner in the governance record (M8 - Heatmap, Reports, Model
Retrain, Agent Management, Assets/Crown Jewel registry, Connectors) are tracked in
`docs/DEVELOPMENT_STATUS.md` with "-" in the Owner column; ownership for these should be
confirmed with the team rather than assumed from this document.

**Bus-factor note:** every module above has exactly one named owner. This is a structural risk
tracked in `RISK_REGISTER.md` rather than a plan to change here.

---

## 3. Governance Model

The project is governed by a single mandatory workflow, defined in `CLAUDE.md` Section 0 and
binding on every change to the codebase, regardless of who makes it:

| Step | Action |
|------|--------|
| 1 | **Understand** - read the request, inspect relevant files read-only |
| 2 | **Investigate** - identify affected files, dependencies, risks to other modules |
| 3 | **Explain** - tell the owner what needs to change, which files, what could break |
| 4 | **Ask Permission** - present the exact plan and wait for explicit approval before starting |
| 5 | **Implement** - after approval only, exactly what was authorized, no extras |
| 6 | **Verify** - run safe, non-destructive tests; confirm nothing broke |
| 7 | **Report** - explain what changed, which files, test results, what remains |

Two rules sharpen this workflow and are treated as non-negotiable (`CLAUDE.md` Section 1,
"FYP Protection Rules"):

- **Analysis permission is not implementation permission.** Being allowed to investigate and
  explain a change does not imply being allowed to make it.
- **Approval of one change is not approval of related changes.** Each change is scoped
  individually.

Additional protection rules relevant to project planning:

- Never change the ML model selection (XGBoost, LSTM Autoencoder, Isolation Forest) without
  approval - see `docs/DECISIONS.md` D1.
- Never redesign the architecture independently.
- Never modify a teammate's module without owner approval and coordination.
- Respect the approved project scope; do not add features outside it.

**Cross-module changes** - defined as any change touching a module owned by someone other than
the person making the change - require both: (a) approval from that module's owner, and (b)
coordination with the owning teammate before implementation begins. This is the primary
mechanism that keeps the three parallel branches from silently diverging or breaking each
other's work.

---

## 4. Decision Authority

All architectural and technical decisions of consequence are recorded in `docs/DECISIONS.md`,
not restated here. As of this writing that log contains seven entries (D1–D7), covering ML
model selection, self-hosted infrastructure, the database/time-series stack, the frontend
stack, the training dataset, the asynchronous pipeline design, and the documentation system
itself. Any new architectural decision should be added there, with status (`Approved` /
`Rejected` / `Pending`), rationale, and reversal cost - following the template already defined
in that file.

---

## 5. Supervision

The project has an academic supervisor whose feedback drives at least one confirmed milestone:
the security-hardening work implemented on 2026-10-10 was explicitly based on a supervisor
meeting held on 2026-10-08 (see the project-root `CHANGELOG.md` and `MILESTONES.md` in this
folder). Architectural decisions carrying "High" reversal cost in `docs/DECISIONS.md`
(for example D1, ML model selection) are marked as requiring supervisor approval in addition to
team agreement.

---

## 6. How This Plan Relates to Other Documents

| Question | Where to look |
|----------|---------------|
| What was decided, and why? | `docs/DECISIONS.md` |
| What is the current build status, module by module? | `docs/DEVELOPMENT_STATUS.md` |
| What bugs are open? | `docs/KNOWN_ISSUES.md` |
| What's the timeline of major events? | `MILESTONES.md` (this folder) |
| What work remains, broken down by module? | `TASK_BREAKDOWN.md` (this folder) |
| What could go wrong, and how is it mitigated? | `RISK_REGISTER.md` (this folder) |
| What changed and when, in changelog form? | `CHANGELOG.md` (this folder) and the project-root `CHANGELOG.md` |
| What's the current snapshot/release state? | `RELEASE_NOTES.md` (this folder) |

---

*Last updated: 2026-12-03*
