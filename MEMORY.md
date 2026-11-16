# BTI Platform — Memory Index

This file is a **repository document** that indexes all project knowledge files.

> **IMPORTANT — Two Separate Memory Systems:**
>
> 1. **This file (`MEMORY.md`)** — a project document in the repository. Used by developers
>    and Claude to navigate project documentation. Committed to Git.
>
> 2. **Claude Code automatic memory** — stored at:
>    `C:\Users\MOUEED\.claude\projects\f--fyp-project-sprint-work\memory\`
>    This is Claude's personal session memory across conversations. It lives OUTSIDE
>    the repository and is NOT committed to Git. It is managed separately by Claude Code.
>
> These are independent. Creating this file does NOT activate Claude's auto-memory.

---

## Project Documentation Index

| File | Purpose | Last Updated |
|------|---------|-------------|
| [`CLAUDE.md`](CLAUDE.md) | Architecture, rules, known issues, session checklist | 2026-11-16 |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Detailed system architecture and data flows | 2026-11-16 |
| [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) | Human-readable API reference | 2026-11-16 |
| [`docs/DEVELOPMENT_STATUS.md`](docs/DEVELOPMENT_STATUS.md) | Per-module implementation status | 2026-11-16 |
| [`docs/KNOWN_ISSUES.md`](docs/KNOWN_ISSUES.md) | Confirmed bugs and unresolved problems | 2026-11-16 |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Approved and rejected architectural decisions | 2026-11-16 |
| [`docs/PROJECT_LOG.md`](docs/PROJECT_LOG.md) | Development history and session log | 2026-11-16 |
| [`docs/BTI_API_Collection.postman.json`](docs/BTI_API_Collection.postman.json) | Postman API collection (machine-readable) | — |
| [`docs/module-implementation-comparison.md`](docs/module-implementation-comparison.md) | Module comparison reference | — |

---

## Quick Reference

| Need | Go To |
|------|-------|
| Architecture overview | `CLAUDE.md` Section 5 |
| Detailed data flows | `docs/ARCHITECTURE.md` |
| What's broken | `docs/KNOWN_ISSUES.md` |
| What's done vs. pending | `docs/DEVELOPMENT_STATUS.md` |
| Why a decision was made | `docs/DECISIONS.md` |
| API endpoint details | `docs/API_DOCUMENTATION.md` |
| Development history | `docs/PROJECT_LOG.md` |
| Permission rules | `CLAUDE.md` Section 0 |
| Dev commands | `CLAUDE.md` Section 13 |
| Known bugs | `CLAUDE.md` Section 7 |

---

## FYP Team

| Member | Modules | Branch |
|--------|---------|--------|
| Abdul Moueed (owner) | M3, M4, M5, M5.1 | `feature/moueed-m3-m4-m5` |
| Kashif | M1, M2, Auth | `feature/kashif-auth-m1-m2` |
| Hamza | M6, M7, M9 | `feature/hamza-m6-m7-m9` |

---

## Open Issues Summary

| ID | Severity | Summary |
|----|----------|---------|
| B1 | Critical | PDF export crash — bad import in `incidents.py:443` |
| B2 | Critical | CORS wildcard + credentials — browser spec violation in `main.py` |
| B3 | Critical | `JWT_SECRET_KEY = "changeme"` default in `config.py` |
| B4 | High | `localhost:9000` hardcoded in `storage.py` presigned URLs |
| B5 | High | Synthetic fake data served silently in `risk.py` |
| B6 | High | Test file content unverified (17+ files) |

---

*Last updated: 2026-11-16*
