# BTI Platform - Data Privacy & Security Architecture for SME Deployment

*2026-09-25 · BTI Platform FYP*

---

## 1. Overview

The BTI (Behavioral Threat Intelligence) platform monitors employee activity to detect insider threats. Deploying such a system inside a Small or Medium Enterprise (SME) introduces serious legal, ethical, and technical obligations. This report covers what data is collected, how it must be protected, what compliance frameworks apply, and how the system should be architected to be both secure and legally defensible.

---

## 2. What Data the Platform Collects

Understanding the data footprint is the first step in any privacy architecture.

### 2.1 Monitored Data Types

| Data Category | Examples | Sensitivity |
|---|---|---|
| Authentication logs | Login times, failed attempts, after-hours access | Medium |
| File system activity | File reads, writes, copies, deletions | High |
| Network activity | HTTP requests, URLs visited, upload/download volumes | High |
| Email metadata | Emails sent, recipients, attachment counts | High |
| Device events | USB insertions, removable media use | Medium |
| Behavioral scores | LSTM anomaly score, risk band, SHAP explanations | Very High |
| Derived identifiers | user_id, department, asset tier | Medium |

### 2.2 What Is NOT Collected

The CERT-based feature set summarizes daily activity into 13 numeric features - it does not capture:
- Email body content
- File contents
- Web page content
- Keystrokes or screenshots

This aggregation-first approach is a critical privacy design choice. Raw log data is reduced to behavioral metrics before any ML inference runs.

---

## 3. Applicable Compliance Frameworks

An SME deploying this system in Pakistan or internationally must consider the following:

### 3.1 Pakistan - PECA and Proposed Data Protection Bill

| Requirement | BTI Implication |
|---|---|
| Employee monitoring must be disclosed | Employees must be informed in writing that activity is monitored |
| Data must not be used outside stated purpose | BTI data cannot be repurposed for performance reviews |
| Sensitive data requires heightened protection | Risk scores and behavioral profiles are sensitive |

### 3.2 GDPR (if EU employees or clients are involved)

| Principle | How BTI Must Comply |
|---|---|
| Lawful basis | Monitoring must be justified as "legitimate interest" or contractual necessity |
| Data minimisation | Only the 13 behavioral features - no raw log retention beyond processing window |
| Purpose limitation | Threat detection only - not performance management |
| Right to erasure | Users can request deletion of their behavioral history |
| Data Protection Impact Assessment (DPIA) | Required before deployment in any EU context |

### 3.3 ISO/IEC 27001 - Information Security Management

The BTI platform should align with ISO 27001 controls for:
- Access control (A.9)
- Cryptography (A.10)
- Logging and monitoring (A.12)
- Supplier relationships and third-party data (A.15)

---

## 4. Security Architecture

### 4.1 Layered Defense Model

```
┌──────────────────────────────────────────────────────────────────┐
│                        NETWORK PERIMETER                         │
│  VPN / Firewall  →  Only port 443 (HTTPS) exposed externally    │
├──────────────────────────────────────────────────────────────────┤
│                        APPLICATION LAYER                         │
│  FastAPI (HTTPS/TLS 1.3)  ·  JWT Authentication  ·  RBAC        │
├──────────────────────────────────────────────────────────────────┤
│                         SERVICE LAYER                            │
│  Pipeline Worker  ·  LSTM Service  ·  Alert Dispatcher           │
├──────────────────────────────────────────────────────────────────┤
│                         DATA LAYER                               │
│  PostgreSQL (encrypted at rest)  ·  Redis (no persistence)       │
├──────────────────────────────────────────────────────────────────┤
│                     ML ARTIFACTS LAYER                           │
│  lstm_model.h5  ·  lstm_threshold.json  (read-only mount)        │
└──────────────────────────────────────────────────────────────────┘
```

### 4.2 Authentication and Authorization

| Control | Implementation |
|---|---|
| API Authentication | JWT (JSON Web Token) with short expiry (15 min access, 7 day refresh) |
| Role-Based Access Control | ANALYST, MANAGER, ADMIN roles - each with scoped permissions |
| Dashboard Access | Analysts see risk scores but not raw feature values |
| Admin Functions | Only ADMIN role can view SHAP explanations and MITRE ATT&CK mappings |
| Audit Trail | Every API call that reads or modifies risk data is written to `AuditLog` |

### 4.3 Data Encryption

| Data State | Encryption Method |
|---|---|
| In transit (API) | TLS 1.3 - enforced via reverse proxy (NGINX) |
| In transit (RabbitMQ) | TLS with mutual certificate authentication |
| At rest (PostgreSQL) | AES-256 via pgcrypto or filesystem-level encryption (LUKS on Linux) |
| At rest (Redis) | Redis runs in-memory only - persistence disabled to prevent unencrypted disk writes |
| ML artifacts (h5, pkl) | Read-only volume mount - no runtime write access |

### 4.4 Secrets Management

| Secret | Storage Method |
|---|---|
| Database credentials | `.env` file (not committed to git) or Docker secrets |
| JWT signing key | Environment variable - rotated every 90 days |
| RabbitMQ credentials | Docker secrets or Vault |
| SMTP credentials (alerts) | Environment variable |

**Critical:** The `.env` file must never be committed to version control. Use `.gitignore` to enforce this.

---

## 5. Data Minimisation and Retention

### 5.1 What to Retain and For How Long

| Data Type | Retention Period | Reason |
|---|---|---|
| Daily behavioral features (13 cols) | 90 days rolling | LSTM window requires 10 days; 90 days gives audit buffer |
| Risk scores and risk bands | 1 year | Incident investigation and pattern review |
| Alert records | 1 year | Legal and HR use |
| SHAP explanations | 1 year (linked to risk score) | Explainability for investigations |
| Audit logs | 3 years | Compliance and forensic requirement |
| Raw event payloads from RabbitMQ | Not persisted | Consumed and discarded after pipeline processing |

### 5.2 Automatic Purging

A scheduled task (cron job) should delete records beyond retention window:

```python
# Example: delete behavioral features older than 90 days
DELETE FROM user_daily_features WHERE created_at < NOW() - INTERVAL '90 days';
```

---

## 6. Employee Privacy Rights

### 6.1 Transparency Requirements

Before deploying BTI in any organization, the following must be in place:

1. **Written Monitoring Policy** - distributed to all employees, signed as part of employment contract or updated addendum.
2. **Acceptable Use Policy (AUP)** - defines what constitutes acceptable and unacceptable system use.
3. **Data Subject Notice** - explains what is collected, why, how long it is retained, and who can access it.

### 6.2 What Employees Are Entitled To

| Right | BTI Response |
|---|---|
| Know they are monitored | Policy disclosure before deployment |
| Access their own data | API endpoint to export personal risk history (GDPR Art. 15) |
| Request correction | Manual review process if a score appears inaccurate |
| Request deletion | Soft-delete of behavioral records within retention limits |
| Appeal a decision | Risk scores are advisory - no automated disciplinary action without human review |

### 6.3 Human-in-the-Loop Requirement

**No automated adverse action** should be taken based solely on BTI risk scores. CRITICAL and HIGH band alerts must route to a human security analyst before any HR or disciplinary consequence. The SHAP explanation and MITRE ATT&CK mapping exists precisely to help a human analyst evaluate the signal - not to replace their judgment.

---

## 7. Deployment Architecture for SME

### 7.1 Recommended On-Premises Deployment

For an SME that cannot use cloud infrastructure due to data residency requirements:

```
┌─────────────────────────────────────────────────────────┐
│                    SME Internal Network                  │
│                                                         │
│  ┌───────────────┐    ┌───────────────────────────┐    │
│  │  Log Collector│───▶│  RabbitMQ Message Broker  │    │
│  │  (Agent/SIEM) │    │  (Internal, TLS-secured)  │    │
│  └───────────────┘    └────────────┬──────────────┘    │
│                                    │                    │
│                         ┌──────────▼──────────┐        │
│                         │   Pipeline Worker   │        │
│                         │   (LSTM + IF + Risk)│        │
│                         └──────────┬──────────┘        │
│                                    │                    │
│              ┌─────────────────────▼──────────────┐    │
│              │  PostgreSQL (encrypted at rest)      │    │
│              │  Redis (in-memory cache only)        │    │
│              └─────────────────────┬──────────────┘    │
│                                    │                    │
│                         ┌──────────▼──────────┐        │
│                         │   FastAPI Backend    │        │
│                         │   + NGINX (TLS 1.3)  │        │
│                         └──────────┬──────────┘        │
│                                    │                    │
│                         ┌──────────▼──────────┐        │
│                         │  React / Electron    │        │
│                         │  Dashboard           │        │
│                         └─────────────────────┘        │
└─────────────────────────────────────────────────────────┘
```

All components run inside Docker Compose on a **dedicated server** - not shared with production workloads.

### 7.2 Network Segmentation

| Zone | What Lives Here | Access Rule |
|---|---|---|
| Management Zone | BTI server, PostgreSQL, Redis, RabbitMQ | Only IT admin and security team can connect |
| Log Collection Zone | Log forwarders, SIEM connectors | One-way push to RabbitMQ only |
| Dashboard Zone | Analyst and manager browser access | HTTPS to FastAPI only - no direct DB access |
| Internet | None | BTI has no internet-facing components |

### 7.3 Docker Security Hardening

| Practice | Implementation |
|---|---|
| Read-only containers | ML artifacts mounted as read-only volume |
| Non-root user | All containers run as non-root (USER 1000) |
| No privileged mode | `privileged: false` in docker-compose.yml |
| Network isolation | Internal Docker network - only NGINX port 443 exposed to host |
| Resource limits | `mem_limit` and `cpus` caps prevent runaway processes |
| Image scanning | Trivy or Docker Scout scan on every image before deployment |

---

## 8. Incident Response for Insider Threat Alerts

When the BTI platform generates a CRITICAL or HIGH alert, a defined response process must exist.

### 8.1 Alert Response Flowchart

```
BTI Alert Generated (CRITICAL or HIGH)
            │
            ▼
   Security Analyst Reviews
   - Risk score and band
   - SHAP top 5 features
   - MITRE ATT&CK TTPs
   - Timeline of anomalous days
            │
     ┌──────┴──────┐
     │             │
  False Positive  True Positive
     │             │
  Close Alert    Escalate to
  + Record       HR / Legal / Management
  Reason              │
                      ▼
              Evidence Preservation
              - Export audit log
              - Snapshot behavioral history
              - Chain of custody document
                      │
                      ▼
              HR / Legal Action
              (outside BTI platform)
```

### 8.2 Evidence Handling Rules

1. **Do not delete** the user's behavioral records once an investigation is open - suspend the retention purge for that user_id.
2. Export the full audit log trail for the period in question.
3. All access to the subject's data during investigation must itself be logged.
4. Chain of custody must be maintained for any data submitted to HR or legal proceedings.

---

## 9. SME-Specific Recommendations

| Recommendation | Why It Matters |
|---|---|
| Get legal sign-off before deployment | Monitoring without disclosure is unlawful in most jurisdictions |
| Appoint a Data Protection Owner | Someone responsible for compliance - does not need to be full-time |
| Limit dashboard access to 2–3 security staff | Fewer people with access = smaller attack surface |
| Run a pilot on IT/security team first | Validates the system before monitoring the full workforce |
| Test alert thresholds before go-live | Tune CRITICAL/HIGH bands to match SME's risk tolerance |
| Document every configuration change | Audit trail for the platform itself, not just user events |
| Schedule quarterly access reviews | Remove stale accounts; confirm RBAC roles are still appropriate |
| Never use BTI scores for performance reviews | This breaches purpose limitation and exposes the organization to legal liability |

---

## 10. Summary

| Area | Status |
|---|---|
| Data collection | Aggregated behavioral metrics only - no content surveillance |
| Compliance | PECA / GDPR / ISO 27001 aligned with proper disclosure policy |
| Encryption | TLS 1.3 in transit, AES-256 at rest, no plaintext secrets in code |
| Access control | JWT + RBAC, audit log on every sensitive access |
| Human oversight | CRITICAL/HIGH alerts require analyst review before any action |
| Retention | 90-day features, 1-year scores, 3-year audit logs with auto-purge |
| Employee rights | Transparency, data access, appeal, and deletion rights supported |
| Incident response | Defined escalation path with evidence preservation protocol |

The BTI platform is designed to detect genuine insider threats with minimal privacy intrusion. Its aggregation-first data model, explainability layer, and human-in-the-loop alert design make it deployable within a privacy-respecting framework - provided the organization fulfills its legal disclosure obligations before go-live.
