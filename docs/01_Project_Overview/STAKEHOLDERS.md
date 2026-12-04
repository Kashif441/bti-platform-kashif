# BTI Platform - Stakeholders

## Project team

| Stakeholder | Role | Modules / responsibility | Branch |
|---|---|---|---|
| **Abdul Moueed** | Project owner | M3 Anomaly Detection, M4 Risk Engine, M5 SHAP Explainability, M5.1 NLP Threat Hunt. Holds final approval authority over all changes per the governance rules in `CLAUDE.md` - "NOTHING changes without explicit owner approval." | `feature/moueed-m3-m4-m5` |
| **Kashif** | Team member | M1 Ingestion, M2 Baseline, Authentication. Also implemented the October 2026 security hardening pass: invite → set-password → admin-approval account lifecycle, TOTP/MFA, security-question identity challenge, heartbeat monitoring, auto-suspension workflow, login lockout, and the PDF/CSV reporting suite - see `docs/10_Project_Management/CHANGELOG.md`. | `feature/kashif-auth-m1-m2` |
| **Hamza** | Team member | M6 Alert Dispatch, M7 Audit Trail, M9 File Evidence Vault / secure storage. | `feature/hamza-m6-m7-m9` |

Cross-module changes require the owner's approval and coordination with the affected
teammate (`CLAUDE.md` Section 3).

## Academic supervisor

The supervisor is a governance stakeholder rather than a code contributor: architectural and
security decisions are periodically reviewed and approved in supervisor meetings. The most
concrete example in the project record is the **2026-10-08 supervisor meeting**, which directly
drove the security hardening changelog item (role rename, account lifecycle, TOTP, security
questions, auto-suspension, input validation, reporting) implemented on 2026-10-10. The
project's permission-gated workflow in `CLAUDE.md` exists in part to keep every change
traceable back to an approval, which matters for supervisor review and academic assessment.

## End-user personas (product stakeholders)

The platform's RBAC model defines four distinct personas, each with different needs from the
system:

| Role | Primary need from the platform |
|---|---|
| **Admin** | Full visibility and control - user management, account approval, platform settings, every management view |
| **IT Head** (`it_head`, formerly `hod`) | Operational authority over user lifecycle - approving/suspending/reactivating accounts, receiving auto-suspension and heartbeat alerts, same management visibility as Admin except user-management CRUD |
| **Analyst** | Day-to-day SOC workflow - dashboard, alerts, incidents, threat hunting, user risk profiles with SHAP explanations; explicitly does **not** need (and does not get) heatmap, asset registry, connector config, or audit access |
| **Employee** (monitored end user) | Minimal platform surface - only the secure storage/evidence vault, agent download, and their own file-scan history; everything else returns 403 even via direct API call, which is the behavior demonstrated in `DEMO_GUIDE.md` Step 10 |

The Analyst, IT Head, and Admin personas are also the direct consumers of the explainability
work in M5 - SHAP output and MITRE mapping exist specifically because these personas are human
reviewers who need to trust and act on a risk score, not just receive it.

## Indirect stakeholder: the SME deployment target

The platform's design decisions (self-hosted Docker Compose stack, no cloud dependency, no
per-seat licensing) are made on behalf of a stakeholder who does not appear in the project team
or supervisor meetings but shapes nearly every architectural decision in `docs/DECISIONS.md`:
a small/medium enterprise with limited security budget and no dedicated SOC team. Objective 1
in `OBJECTIVES.md` and Decision D2 in `docs/DECISIONS.md` both exist to serve this persona.

---
*Last updated: 2026-12-03*
