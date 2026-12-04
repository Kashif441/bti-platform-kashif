# BTI Platform - Software Requirements Specification (SRS)

## 1. Purpose

This document specifies the requirements for the **BTI Platform** (Behavioral Threat
Intelligence), an SME-focused insider threat detection and response system built as an
academic Final Year Project (FYP). It defines what the system does (functional
requirements), the qualities it must exhibit (non-functional requirements), and the
constraints under which it operates.

This SRS summarizes and indexes the detailed requirement documents in this folder; it
does not duplicate their content.

## 2. Scope

BTI Platform ingests behavioral telemetry from a Windows endpoint agent and third-party
connectors (VPN, GitLab, Google Drive, Jira, Slack, Gmail), scores every user for insider
threat risk using a three-model ML ensemble plus baseline/context/asset signals, explains
each score with SHAP, dispatches alerts, manages SOC incidents, maintains an immutable
audit trail, and exposes a role-gated React dashboard. It is designed to run fully
self-hosted via Docker Compose, without dependency on paid cloud services, matching the
SME target market defined in the project proposal.

Out of scope: multi-tenant SaaS operation, mobile agents, non-Windows endpoint agents,
and real-time (sub-second) alerting - the pipeline is asynchronous by design (see
[`NON_FUNCTIONAL_REQUIREMENTS.md`](NON_FUNCTIONAL_REQUIREMENTS.md)).

## 3. Intended Audience

- The FYP supervisor and evaluation panel
- The three team members (Abdul Moueed, Kashif, Hamza) and their respective module
  ownership, per `CLAUDE.md` Section 3
- Future maintainers extending the platform past the FYP submission

## 4. Definitions, Acronyms, Terms

| Term | Meaning |
|------|---------|
| CERT features | The 13 standardized behavioral counters derived from the CERT Insider Threat Dataset r4.2/r6.2: `login_count`, `after_hours_logins`, `logoff_count`, `file_ops_count`, `exe_file_count`, `http_count`, `unique_urls`, `device_events`, `emails_sent`, `emails_after_hours`, `avg_attachments`, `session_ratio`, `after_hrs_ratio` |
| Signal A | ML anomaly score - fusion of XGBoost and LSTM Autoencoder (`A = 0.9×LSTM + 0.1×XGB`, or XGBoost alone if <10 days of history) |
| Signal B | Baseline deviation - 14-day rolling per-user z-score deviation across CERT features |
| Signal C | Context indicators - rule-based boost for after-hours activity, USB/device events, executable file access, after-hours email volume |
| Signal D | Asset sensitivity tier (Crown Jewel registry): TIER1=1.0, TIER2=0.75, TIER3=0.5, TIER4=0.25 |
| Risk score (R) | `R = sigmoid(0.40A + 0.35B + 0.15C + 0.10D)`, mapped to a risk band |
| Risk band | LOW (<0.30), MEDIUM (0.30–0.60), HIGH (0.60–0.85), CRITICAL (>0.85) |
| Crown Jewel | An asset registered in the 4-tier sensitivity registry used to compute Signal D |
| SOC | Security Operations Center - the analyst/incident-management workflow surfaced in the frontend |
| Vault | The MinIO-backed per-user encrypted file storage (M9), TOTP-gated for employees |
| Agent | The Electron-based Windows endpoint application that collects telemetry and uploads it via HMAC-token-authenticated requests |

## 5. References

- [`FUNCTIONAL_REQUIREMENTS.md`](FUNCTIONAL_REQUIREMENTS.md) - full FR-xxx list by module
- [`NON_FUNCTIONAL_REQUIREMENTS.md`](NON_FUNCTIONAL_REQUIREMENTS.md) - performance, reliability, security NFRs
- [`USER_STORIES.md`](USER_STORIES.md), [`USE_CASES.md`](USE_CASES.md), [`BUSINESS_RULES.md`](BUSINESS_RULES.md), [`ACCEPTANCE_CRITERIA.md`](ACCEPTANCE_CRITERIA.md)
- `../03_System_Design/SYSTEM_ARCHITECTURE.md` and `../../docs/ARCHITECTURE.md` (existing flat doc) for implementation-level architecture
- `../../CLAUDE.md` - governing project memory, known issues (B1–B6), team structure
- `../../docs/module-implementation-comparison.md` - proposal-vs-implementation gap analysis, the primary source of truth for "is this actually built" questions

## 6. Overview of Requirements

### 6.1 Functional requirements (summary)

The system is organized into FYP proposal modules M1 through M9 plus cross-cutting
Auth/Account-lifecycle, Reports, Retrain, and Agent-management capabilities. Every
module is **implemented**, several with gaps noted honestly rather than hidden - see
the Status column in [`FUNCTIONAL_REQUIREMENTS.md`](FUNCTIONAL_REQUIREMENTS.md) for the
authoritative, per-requirement breakdown (e.g. M1.1 asset tiers, M4 weight persistence,
M8 department fallback mapping).

### 6.2 Non-functional requirements (summary)

The architecture is deliberately asynchronous (RabbitMQ-decoupled ingestion),
self-hosted (Docker Compose, no cloud dependency), and explainable (SHAP + MITRE ATT&CK
on every scored event). Known weaknesses - extreme class imbalance in two of the three
ML models, no built-in HTTPS termination, Windows-only agent - are documented rather
than glossed over. Full detail in
[`NON_FUNCTIONAL_REQUIREMENTS.md`](NON_FUNCTIONAL_REQUIREMENTS.md).

### 6.3 Constraints

- Academic FYP scope: no paid or license-restricted dependencies (per `CLAUDE.md`
  Section 1, FYP Protection Rules)
- ML model choice (XGBoost, LSTM, Isolation Forest) is fixed and trained on CERT
  r4.2/r6.2; changing it requires full retraining (Decision D1/D5 in
  `../../docs/DECISIONS.md`)
- Self-hosted infrastructure only - PostgreSQL+TimescaleDB, RabbitMQ, Redis, MinIO, all
  via Docker Compose (Decision D2)

## 7. Document Control

This SRS and its referenced requirement documents are living documents. Changes follow
the mandatory workflow in `CLAUDE.md` Section 0 - requirement changes affecting approved
scope require explicit owner approval before implementation.

---

*Last updated: 2026-12-03*
