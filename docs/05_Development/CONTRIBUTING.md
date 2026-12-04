# BTI Platform - Contributing Guide

BTI Platform is an academic Final Year Project, not an open-source project accepting
outside contributions. This file explains how the three team members (and any AI coding
assistant acting on their behalf) work on the codebase. The authoritative, binding version
of these rules is `CLAUDE.md` at the repository root - this file is a summary for human
contributors; if the two ever disagree, `CLAUDE.md` wins.

---

## 1. Team and branch model

| Member | Branch | Modules owned |
|--------|--------|---------|
| Abdul Moueed (owner) | `feature/moueed-m3-m4-m5` | M3 Anomaly Detection, M4 Risk Engine, M5 SHAP Explainability, M5.1 NLP Threat Hunt |
| Kashif | `feature/kashif-auth-m1-m2` | M1 Ingestion, M2 Baseline, Authentication |
| Hamza | `feature/hamza-m6-m7-m9` | M6 Alerts, M7 Audit, M9 Storage |

Each member works on their own branch against their own modules. Cross-module changes
require the owning member's coordination and the project owner's approval before merging.

---

## 2. The mandatory workflow

Every piece of work - whether done by a team member or an AI assistant - follows this
sequence, with no steps skipped:

| Step | Action |
|------|--------|
| 1. Understand | Read the request fully. Inspect relevant files read-only. |
| 2. Investigate | Identify affected files, dependencies, and risk to other modules. |
| 3. Explain | State plainly what needs to change, which files are affected, and what could break. |
| 4. Ask permission | Present the exact plan and wait for explicit approval before touching anything. |
| 5. Implement | After approval only, implement exactly what was authorized - nothing extra. |
| 6. Verify | Run safe, non-destructive tests and confirm nothing else broke. |
| 7. Report | Explain what changed, which files were affected, test results, and what remains. |

Approval of one change does not imply approval of a related change, and permission to
analyze is not permission to implement. When in doubt: stop, explain, ask.

---

## 3. FYP protection rules (non-negotiable)

- Never remove, replace, or disable existing working functionality without approval.
- Never change the ML model selection (XGBoost, LSTM Autoencoder, Isolation Forest) without
  approval - this is a core architectural decision (`docs/DECISIONS.md`, D1) with a high
  reversal cost.
- Never redesign the architecture independently.
- Never introduce paid or license-restricted dependencies - the project is scoped for
  SME affordability on fully open-source infrastructure.
- Never modify a teammate's module without their coordination and the owner's approval.
- Never discard existing Git changes, or perform destructive Git operations (force push,
  `reset --hard`, branch deletion) without explicit instruction.
- Never expose credentials, tokens, or private configuration values in any file, commit,
  log, or documentation page. See `docs/05_Development/ENVIRONMENT_VARIABLES.md` and
  `docs/SECRET_MANAGEMENT.md`.
- Never mark a feature complete unless it has actually been implemented and verified -
  several modules in `docs/DEVELOPMENT_STATUS.md` are marked partial or unverified
  specifically to avoid this.
- Respect the approved project scope; do not add features outside it without the owner's
  sign-off (features built beyond the original proposal, such as MITRE ATT&CK mapping or
  the XGBoost model, were deliberate bonus additions approved along the way - see
  `docs/module-implementation-comparison.md`).

---

## 4. Before starting any session

- Read `CLAUDE.md` in full.
- Run `git status` and `git log --oneline -5` (read-only).
- Confirm the current branch matches the module being worked on.
- Review `docs/KNOWN_ISSUES.md` for open bugs that might affect the area being touched.
- Review `docs/DEVELOPMENT_STATUS.md` for the current per-module status.
- Do not repeat already-completed work without first verifying it is actually missing or
  broken, and do not assume a previous session's implementation succeeded without checking.

---

## 5. Submitting a change

1. Work on your own feature branch (see Section 1).
2. Follow the mandatory workflow in Section 2 for every change, however small.
3. Record any significant architectural or technical decision in `docs/DECISIONS.md` using
   the template at the bottom of that file, with the owner's approval noted.
4. Update `docs/DEVELOPMENT_STATUS.md` and `docs/KNOWN_ISSUES.md` if the change affects
   module status or resolves/introduces a known issue - but only after the owner confirms
   the documentation should be updated (Step 7 of the mandatory workflow: "Ask before
   updating docs").
5. Do not merge into `main`/`master` without the owner's explicit approval.

*Last updated: 2026-12-03*
