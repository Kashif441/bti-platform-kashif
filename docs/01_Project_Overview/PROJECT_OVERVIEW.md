# BTI Platform - Project Overview

## What it is

**BTI Platform** (Behavioral Threat Intelligence) is an SME-focused insider threat detection
and response platform. It continuously collects behavioral telemetry from employee endpoints
and third-party business tools, scores each user's risk using a three-model ML ensemble, and
routes high-risk activity through a SOC-style alerting, incident-management, and audit
workflow - all running on self-hosted, open-source infrastructure.

It is being built as an academic **Final Year Project (FYP)** by a team of three.

## The problem it solves

Enterprise-grade insider threat / UEBA (User and Entity Behavior Analytics) tooling (e.g.
Splunk UBA, Exabeam, Microsoft Purview Insider Risk Management) is priced and architected for
large enterprises with dedicated security operations teams and six/seven-figure security
budgets. Small and medium-sized enterprises (SMEs) are left with essentially no insider threat
detection capability, despite being frequent targets of data exfiltration, credential misuse,
and accidental or malicious insider activity. BTI Platform targets this gap: a self-hosted
stack that an SME can run on commodity infrastructure (Docker Compose, no cloud vendor
lock-in, no per-seat SaaS licensing) while still providing ML-driven detection, explainability,
and a compliance-grade audit trail.

## High-level approach

```
Telemetry sources                         ML scoring                          Response
──────────────────                        ───────────                         ────────
Electron Agent (Windows        ┐
  endpoint: logons, file ops,  │
  USB, HTTP, email, browser)   │
                                ├──► Ingestion (M1) ──► 3-model ensemble   ──► Risk Engine (M4)
Connectors (VPN, GitLab,       │      + Asset tier        (XGBoost +            4-signal fusion
  Google Drive, Jira, Slack,   │      enrichment (M1.1)    LSTM Autoencoder +   + sigmoid calibration
  Gmail)                       │                           Isolation Forest,    (M4.2)
                                │                           M3)                      │
CERT Insider Threat Dataset    ┘      Behavioral baseline                           ▼
  v4.2 (offline model training)        (14-day rolling, M2)                  SHAP explanation +
                                                                              MITRE ATT&CK mapping (M5)
                                                                                      │
                                                                                      ▼
                                                                   Alerts (email/Slack, M6) ──► Incidents
                                                                   Audit trail (M7, insert-only)
                                                                   Department heatmap (M8)
                                                                   Secure file evidence vault (M9)
```

In short: endpoint and connector telemetry is normalized and fed through three ML models
trained offline on the CERT r4.2/r6.2 insider threat dataset; their output is fused with a
behavioral baseline, rule-based context indicators, and an asset-sensitivity tier into a single
0–1 risk score; that score is made explainable (SHAP + MITRE ATT&CK technique mapping) and, when
high enough, drives automated alerting, SOC incident creation, and - in sustained CRITICAL
cases - automatic account suspension. Every pipeline decision and analyst action is written to
an insert-only audit log.

## FYP context

- **Type:** Academic Final Year Project.
- **Team:** 3 members, each owning a vertical slice of the module set (see
  [STAKEHOLDERS.md](STAKEHOLDERS.md) for the full breakdown).
- **Governance:** The project is run under a strict permission-gated workflow documented in the
  repository's `CLAUDE.md` - no change lands without the owner's explicit approval, and the ML
  model selection, architecture, and scope are treated as fixed unless the whole team and the
  supervisor agree otherwise.
- **Supervisor involvement:** Architectural and security decisions are periodically reviewed
  with the academic supervisor (see `docs/10_Project_Management/CHANGELOG.md` for an example -
  the October 2026 security hardening pass was driven directly by a supervisor meeting).

## How this `docs/` tree is organized

This folder is the structured FYP documentation set, separate from the flatter day-to-day
engineering docs already in `bti-platform/docs/` (`ARCHITECTURE.md`, `API_DOCUMENTATION.md`,
`KNOWN_ISSUES.md`, `DEVELOPMENT_STATUS.md`, `DECISIONS.md`, `MODEL_EVALUATION.md`,
`SECRET_MANAGEMENT.md`, `module-implementation-comparison.md`). Those files remain the most
up-to-date, line-level-verified source for architecture and bug status; this structured tree
summarizes and organizes that material for FYP deliverable purposes and adds requirements,
design, testing, security, deployment, user, and project-management documentation that did not
previously exist in a single place.

| Folder | Contents |
|---|---|
| `01_Project_Overview/` | This file, scope, objectives, stakeholders |
| `02_Requirements/` | SRS, functional/non-functional requirements, user stories, use cases, business rules, acceptance criteria |
| `03_System_Design/` | Architecture, high/low-level design, component design, database design, ERD, UI/UX design |
| `04_API_Documentation/` | API overview, endpoints, authentication, error handling, versioning |
| `05_Development/` | Coding standards, project structure, dev setup, environment variables, contributing |
| `06_Testing/` | Test strategy, plan, cases, scenarios, unit/integration/performance testing |
| `07_Security/` | Security requirements, authN/authZ, data privacy, threat model |
| `08_Deployment_Operations/` | Deployment guide, CI/CD, infrastructure, monitoring/logging, backup/recovery, troubleshooting |
| `09_User_Documentation/` | User manual, admin guide, FAQ, troubleshooting guide |
| `10_Project_Management/` | Project plan, milestones, task breakdown, risk register, changelog, release notes |

Where a fact in this tree could not be independently verified against the source code at the
time of writing, it is marked `[UNVERIFIED]`, matching the convention used in the existing
`docs/KNOWN_ISSUES.md`.

---
*Last updated: 2026-12-03*
