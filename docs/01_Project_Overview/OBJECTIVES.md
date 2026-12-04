# BTI Platform - Objectives

## Primary objective

Provide small and medium-sized enterprises with a **self-hosted, affordable insider threat
detection and response platform** that does not depend on a paid SIEM/UEBA vendor, cloud
subscription, or dedicated security operations headcount, while still offering ML-driven
detection, explainability, and a compliance-grade audit trail (Decision D2).

## Sub-objectives and how they were measured

### 1. Detect anomalous/insider behavior using machine learning

Three models were trained offline on the CERT Insider Threat Dataset and evaluated with
confusion-matrix-derived metrics (full detail in `docs/MODEL_EVALUATION.md`):

| Model | Test set | Accuracy | ROC-AUC | Recall (insider) | Precision (insider) |
|---|---|---|---|---|---|
| XGBoost | 65,114 rows (CERT r4.2) | 0.911 | 0.794 | 0.470 | 0.222 |
| LSTM Autoencoder | 271,144 sequences (CERT r6.2) | 0.949 | 0.805 | 0.417 | 0.003 |
| Isolation Forest | 1,394,010 rows (CERT r6.2) | 0.9999 | 0.881 | 0.00 | 0.00 |

**Honest assessment:** this objective is only partially met. All three datasets are extremely
class-imbalanced (insider ratio ranging from roughly 0.005% to 4.7% depending on dataset
version/labeling), so high accuracy and even high ROC-AUC are misleading on their own -
Isolation Forest has the best ROC-AUC (0.881) but caught zero actual insiders at its chosen
threshold. XGBoost is the only model with usable, non-zero precision and recall (~47% recall).
This is why the platform does not rely on any single model: Signal A fuses LSTM and XGBoost
(`A = 0.9×LSTM + 0.1×XGB`), and Isolation Forest output is kept supplemental rather than
decisive. The realistic objective is "flag enough true positives to be useful to a human
analyst, while keeping false positives survivable," not "achieve high recall unsupervised" -
see Objective 3 below for how explainability is used to compensate.

### 2. Reduce false-positive fatigue via behavioral and contextual fusion

Signal A (ML anomaly) is deliberately weighted only 40% in the final risk score; the remaining
60% comes from a per-user 14-day behavioral baseline deviation (35%), rule-based context
indicators such as after-hours ratio and USB/device activity (15%), and asset sensitivity tier
(10%). This fusion is a design response to the weak standalone precision of the ML models
above - a single anomalous ML score should not, by itself, be enough to generate a CRITICAL
alert.

### 3. Make every risk score explainable, not just a number

Every risk score that crosses an alerting threshold carries a SHAP (TreeExplainer /
GradientExplainer) breakdown of the top contributing features, rendered as a plain-language
narrative and a waterfall chart in the analyst UI, plus a MITRE ATT&CK technique mapping
(bonus scope, not in the original proposal). This objective exists specifically because the
underlying detectors are imperfect (Objective 1): giving the analyst the "why" lets a human
catch false positives and contextualize true positives faster than a bare score could.

### 4. Provide a complete SOC-style operational workflow, not just a scoring engine

Measured by module completeness rather than a numeric metric: alert dispatch with SLA-based
escalation (M6), insert-only audit logging of every pipeline decision and analyst action (M7),
department-level risk visibility (M8), a secure evidence/backup vault with RBAC (M9), and
incident case management with status transitions. Per `docs/DEVELOPMENT_STATUS.md`, M6–M9 are
functionally complete, with two known defects tracked (B1: PDF export crash, B4: presigned URL
hardcoded to `localhost`).

### 5. Keep the system auditable and governed for an academic deliverable

Every architectural and security decision is logged in `docs/DECISIONS.md` with rationale and
reversal cost; every known defect is logged in `docs/KNOWN_ISSUES.md` from direct source
inspection rather than assumption. This objective is about the integrity of the FYP process
itself, not the running system, and is enforced by the governance rules in the repository's
`CLAUDE.md`.

## What "done" means for this project

Given the above, the project does not claim state-of-the-art detection accuracy. It claims:
a working, self-hosted, three-model ensemble detection pipeline; a transparent, auditable risk
fusion and explanation layer; and a complete role-based SOC workflow around that pipeline -
which is the realistic, demonstrable scope for an SME-targeted FYP.

---
*Last updated: 2026-12-03*
