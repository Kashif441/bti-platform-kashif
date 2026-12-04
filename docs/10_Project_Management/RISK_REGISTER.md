# BTI Platform - Risk Register

Risks are grouped by category. Likelihood and Impact are rated Low / Medium / High. This
register does not replace `docs/KNOWN_ISSUES.md`, which remains the authoritative bug tracker -
risks R1–R6 below are those same bugs reframed in risk terms (consequence, likelihood of being
hit, mitigation), for project-planning purposes.

---

## A. Technical risks (reframed from `docs/KNOWN_ISSUES.md`)

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R1 | PDF incident export is broken (B1: bad import of `_synthetic_fallback` in `incidents.py`) - any analyst who tries it gets a 500 error | High (any attempt triggers it) | Medium - a working feature is unusable, but no data is corrupted | Remove the bad import; verify the correct export function name; add a regression test before closing B1 |
| R2 | CORS misconfiguration (B2: `allow_origins=["*"]` with `allow_credentials=True`) will fail browser-side auth in some or all production configurations | High in any non-local deployment | High - authentication itself may fail | Replace wildcard origin with an explicit list from `CORS_ORIGINS`; test in a non-localhost browser context before any demo outside the dev machine |
| R3 | Insecure JWT secret default (B3: `JWT_SECRET_KEY = "changeme"`) - any environment that forgets to set the env var runs with a public, guessable signing key | Medium (depends on deployment discipline) | Critical - complete authentication compromise, forgeable tokens | Make the setting required with no default so the app refuses to start without it; document this prominently in `SETUP.md` (already done) |
| R4 | Hardcoded `localhost:9000` in MinIO presigned URLs (B4) breaks file upload/download outside local dev | High in any deployed or even teammate-machine environment | High for M9 - the evidence vault becomes unusable | Read `MINIO_ENDPOINT`/`MINIO_PUBLIC_ENDPOINT` from config instead of a literal string (see `SETUP.md` Section 7 for the intended variable) |
| R5 | Synthetic/fake risk data can be served silently (B5: `is_synthetic: true` with fabricated scores, no UI warning) | Medium - occurs under specific fallback conditions, not every request | High - an analyst could act on fabricated risk data without knowing it | Either surface a clear UI warning when `is_synthetic: true`, or return an explicit empty/404 state instead of synthetic data |
| R6 | Test suite content is unverified (B6: 17+ files in `backend/tests/`, some names suggest placeholder content) | Unknown until verified | Medium - false confidence in test coverage across every module | Read every test file; record which have real assertions in `docs/DEVELOPMENT_STATUS.md`; see `TASK_BREAKDOWN.md` for the per-module breakdown of this same task |

## B. Machine-learning risk

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R7 | Extreme class imbalance in the training data gives two of the three deployed models very low precision/recall at their chosen operating thresholds. Per `docs/MODEL_EVALUATION.md`: LSTM Autoencoder has precision 0.003, F1 0.007 (recall 0.417 - it catches some insiders but floods analysts with false positives); Isolation Forest has the *highest* ROC-AUC of the three (0.881) but recall = 0 at its threshold - it caught zero actual insiders in evaluation. Only XGBoost has usable precision/recall (0.222 / 0.470, F1 0.302). | Already realized, not hypothetical - these are evaluation-set results, not a future possibility | High - the signal-fusion formula (`R = 0.40A + 0.35B + 0.15C + 0.10D`) weights the ML anomaly signal (A) at 40%, and A itself blends LSTM at 90% weight within that signal (`A = 0.9×LSTM + 0.1×XGB`), meaning the platform's primary risk signal leans heavily on the two weakest-performing models at their current thresholds | Re-examine the LSTM/IF operating thresholds for a better recall/precision trade-off; consider re-weighting Signal A fusion toward XGBoost given its materially better precision/recall; treat ROC-AUC as misleading in isolation (as `docs/MODEL_EVALUATION.md` itself notes) and report PR-AUC/recall in any FYP evaluation claims |

## C. Academic / project-management risks

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R8 | Bus factor of 1 per module - every module in `PROJECT_PLAN.md`'s ownership table has exactly one named owner (Moueed: M3/M4/M5/M5.1; Kashif: M1/M2/Auth; Hamza: M6/M7/M9), with several modules (M8, Reports, Retrain, Agent Management) having no named owner at all | Medium - illness, unavailability, or end-of-FYP time pressure on any one person stalls their modules | High for the unowned modules in particular, since there is no one to ask | Assign owners to the currently-unowned modules (M8, Reports, Retrain, Agent Management, Assets, Connectors); ensure each owner's key decisions are written down in `docs/DECISIONS.md` so knowledge isn't solely in one person's head |
| R9 | Scope creep against the approved FYP proposal | Medium - several bonus features already exist beyond the original proposal (MITRE ATT&CK mapping, XGBoost as a third model, PDF forensic export, storage recovery workflow, Gmail connector, NLP hunt, auto-suspension worker - see `docs/module-implementation-comparison.md` "Items Beyond Proposal Scope") | Medium - bonuses strengthen the project but consume time that could go to closing known gaps (B1–B6) or to writing up the FYP itself | `CLAUDE.md`'s protection rules already forbid adding features outside the approved scope without approval; the real risk is enforcement, not the absence of a rule - treat any new bonus-feature proposal as a `docs/DECISIONS.md` entry requiring explicit approval before work starts |
| R10 | Dependency on supervisor approval for high-reversal-cost architectural changes (per `docs/DECISIONS.md`, e.g. D1 ML model selection explicitly requires "supervisor approval, full team agreement, and re-training" before it can change) | Low likelihood of being invoked, but blocking when it is | High if it blocks a needed change during a time-constrained period near submission | Raise any needed high-reversal-cost change with the supervisor as early as possible rather than near a deadline; do not attempt to route around this requirement under time pressure |

## D. Credential-hygiene risk

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R11 | A Google OAuth client-secret JSON file (an untracked file matching the pattern `client_secret_*.apps.googleusercontent.com.json`) is present directly in the outer project directory (`f:\fyp project sprint work\`), **outside** the `bti-platform/` application tree and its `.gitignore` coverage | Medium - the file is untracked today, but it sits in a location that is easy to accidentally `git add -A` from, especially since the outer directory also holds several other loose, uncommitted deliverable files | High if committed - OAuth client secrets committed to a repository (even a private one, and even after later removal) should be treated as compromised, since history retains them | Do not run broad `git add -A`/`git add .` from the outer directory; verify the file is covered by a `.gitignore` rule (or kept entirely outside any git working tree) before any commit from that directory; if it is ever found already committed, rotate the credential immediately rather than relying on history rewriting |

---

## Risk tracking

This register should be revisited whenever `docs/KNOWN_ISSUES.md` gains or resolves an entry, or
when `docs/DECISIONS.md` records a new high-reversal-cost decision. It is not a substitute for
either of those files - it exists to make their contents visible in risk/likelihood/impact terms
for planning purposes.

---

*Last updated: 2026-12-03*
