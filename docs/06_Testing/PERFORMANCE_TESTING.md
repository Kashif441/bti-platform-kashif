# BTI Platform - Performance Testing

## 1. What Exists

The project has existing performance-test scaffolding in `electron-agent/tests/`, but **no
documented performance targets** (latency SLAs, throughput numbers, acceptable queue depth,
etc.) exist anywhere in this project's documentation as of 2026-12-03. This document describes
the scaffolding honestly and recommends defining targets as future work, rather than inventing
numbers that would misrepresent what has actually been measured.

## 2. Existing Performance Test Scripts

| File | Likely focus (inferred from name + pipeline context) |
|------|--------------------------------------------------------|
| `perf-p0-test.js` | Baseline/phase-0 performance check - likely a smoke-level timing test exercising the agent's core event pipeline before any optimization phases were applied |
| `perf-p03-test.js` | Phase 3 performance - Phase 3 elsewhere in this project's docs refers to the transactional outbox pattern (`DEMO_GUIDE.md` §11 architecture diagram: "Transactional outbox (Phase 3)"); this is likely measuring outbox write/publish latency |
| `perf-p03c-e2e-test.js` | Phase 3C end-to-end - likely a fuller timing run through the outbox → delivery path, consistent with "PERF-03C delivery pipeline" referenced in `docs/SECRET_MANAGEMENT.md` (which notes PERF-03C classifies auth failures as `delivery_unknown`, terminal/not retried) |
| `perf-p03c-queue-test.js` | Phase 3C queue-specific - likely measures local queue (`bti-queue.jsonl`) throughput or depth under load, isolated from network calls |
| `perf-p05-identity-auth-test.js` | Phase 5 - identity/auth-specific performance, likely measuring token validation or login latency |
| `perf-p06-auth-e2e-test.js` | Phase 6 - a fuller auth end-to-end timing run, possibly building on P05 |

**Important caveat:** the "likely focus" column above is inferred from filenames and
cross-references to phase names used elsewhere in the project's documentation
(`docs/SECRET_MANAGEMENT.md` mentions "PERF-03C" by name). It has not been confirmed by reading
the scripts themselves. Before relying on these scripts for a performance claim in a report or
defense, open each file and confirm what it actually measures and what thresholds (if any) it
asserts against.

## 3. Running the Existing Scripts

```bash
cd electron-agent
node tests/perf-p0-test.js
node tests/perf-p03-test.js
node tests/perf-p03c-e2e-test.js
node tests/perf-p03c-queue-test.js
node tests/perf-p05-identity-auth-test.js
node tests/perf-p06-auth-e2e-test.js
```

None of these have a documented pass/fail or measured-value result recorded in this project's
existing docs. Run them and record actual output here before citing specific numbers anywhere
else (e.g. a defense document or report).

## 4. What Is Missing

No part of this project's documentation defines:
- Target ingestion throughput (events/sec the backend should sustain)
- Target end-to-end pipeline latency (ingestion → risk score available)
- Target ML inference latency per event (XGBoost, LSTM, Isolation Forest individually or
  combined)
- Acceptable outbox/queue backlog before it's considered a problem
- Frontend page load / API response time targets
- Database query performance targets under realistic data volume

The ML evaluation work that does exist (`docs/MODEL_EVALUATION.md`) is about **model accuracy**
(precision/recall/ROC-AUC on CERT datasets), not runtime performance - it should not be
confused with or substituted for performance testing.

## 5. Recommendation

Treat formal performance testing as **future work**, not a gap to paper over with invented
numbers:

1. Read each existing `perf-*` script and document what it actually measures and whether it
   currently asserts against any threshold.
2. Decide on realistic targets based on the project's stated audience (SME deployment, per
   `docs/DECISIONS.md` D2) - an SME-scale deployment has very different throughput needs than
   an enterprise SOC, and targets should reflect that.
3. Run a basic load test against the ingestion endpoint (`POST /ingestion/events`) to establish
   a baseline before setting a target, rather than guessing a number first.
4. Record baseline measurements in this file once they exist, with the exact command used and
   the environment (hardware, Docker resource limits) they were measured on - performance
   numbers without an environment description are not reproducible and should not be reported
   as if they were.

---

*Last updated: 2026-12-03*
