# BTI Platform - Development Status

**As of: 2026-11-16**
**Branch:** `feature/moueed-m3-m4-m5`

Status legend: ✅ Complete | ⚠️ Complete with issues | 🔧 Partial | ❌ Broken | ❓ Unverified

---

## Module Status

| Module | Status | Backend File(s) | Frontend File(s) | Test File(s) | Notes |
|--------|--------|----------------|-----------------|-------------|-------|
| **M1 - Ingestion** | ✅ | `ingestion.py`, `ingestion_service.py` | - (agent-side) | `test_ingestion.py` | Kashif |
| **M2 - Baseline** | ✅ | `baseline.py`, `baseline_service.py` | - | `test_baseline.py` | Kashif |
| **Auth + JWT** | ✅ | `auth.py`, `security.py` | `Login.jsx` | - | Kashif |
| **TOTP/MFA** | ✅ | `totp_service.py` | `TotpSetup.jsx`, `SecurityChallenge.jsx`, `ResetTotp.jsx` | - | Verified exists; test depth unverified |
| **M3 - Anomaly Detection** | ✅ | `anomaly.py`, `xgboost_service.py`, `lstm_service.py`, `isolation_forest_service.py` | `Dashboard.jsx` | `test_anomaly.py`, `test_xgboost.py`, `test_ml_inference.py`, `test_anomaly_benchmark.py` | Moueed - all ML artifacts present |
| **M4 - Risk Engine** | ⚠️ | `risk.py`, `risk_engine.py` | `Dashboard.jsx` | `test_risk.py`, `test_risk_regression.py`, `test_risk_day7.py` | Moueed - synthetic fallback bug (B5) |
| **M5 - SHAP Explain** | ✅ | `explain.py`, `shap_explainer.py`, `user_explainer.py` | - | `test_explain.py` | Moueed |
| **M5.1 - NLP Hunt** | ✅ | `hunt.py`, `nlp_service.py` | `Hunt.jsx` | - | Moueed |
| **M6 - Alerts** | ✅ | `alerts.py`, `alert_dispatcher.py` | `Alerts.jsx` | `test_alerts.py` | Hamza |
| **M7 - Audit Trail** | ✅ | `audit.py`, `audit_service.py` | `Audit.jsx` | `test_audit.py` | Hamza |
| **M8 - Heatmap** | ✅ | `heatmap.py`, `heatmap_service.py` | `Heatmap.jsx` | - | - |
| **M9 - Storage Vault** | ⚠️ | `storage.py`, `s3_service.py` | `Storage.jsx`, `FileScanHistory.jsx` | - | Hamza - presigned URL bug (B4) |
| **Incidents** | ⚠️ | `incidents.py`, `incident_service.py` | `Incidents.jsx`, `IncidentDetail.jsx` | `test_incidents.py` | PDF export broken (B1) |
| **Assets (Crown Jewel)** | ✅ | `assets.py`, `asset_service.py` | `Assets.jsx` | - | - |
| **Connectors** | ✅ | `connector_config.py`, `connectors/` | `Connectors.jsx`, `connectors/` | - | Slack, Jira, GDrive, VPN, Gmail, GitLab |
| **User Management** | ✅ | `users.py` | `UserManagement.jsx`, `UserProfile.jsx` | - | - |
| **USB Events** | ✅ | `usb.py` | - | - | Electron agent side |
| **Reports** | ❓ | `reports.py` | `Reports.jsx` | - | Files exist; implementation depth unverified |
| **Model Retrain** | ❓ | `retrain.py`, `retrain_service.py` | - | - | Files exist; implementation depth unverified |
| **Agent Management** | ❓ | `agent.py` | `AgentDownload.jsx` | `test_electron_agent.py` | Files exist; depth unverified |
| **Electron Agent** | ✅ | - | - | - | Windows endpoint, 13 CERT features |
| **Docker Compose** | ✅ | `docker-compose.yml` | - | - | All 8 containers start successfully |
| **DB Migrations** | ✅ | `alembic/versions/` | - | - | 20 migrations verified (001–020) |
| **PDF Export** | ❌ | `incidents.py:443` | - | - | ImportError crash - see Bug B1 |

---

## Frontend Pages Inventory

| Page | File | Min. Role | Status | Notes |
|------|------|-----------|--------|-------|
| Landing | `Landing.jsx` | Public | ✅ | - |
| Login | `Login.jsx` | Public | ✅ | - |
| Set Password | `SetPassword.jsx` | Post-login | ✅ | First-time setup |
| Set Security Questions | `SetSecurityQuestions.jsx` | Post-login | ✅ | First-time setup |
| TOTP Setup | `TotpSetup.jsx` | Post-login | ✅ | MFA enrollment |
| Security Challenge | `SecurityChallenge.jsx` | Post-login | ✅ | MFA verification |
| Reset TOTP | `ResetTotp.jsx` | Post-login | ✅ | MFA reset |
| Dashboard | `Dashboard.jsx` | analyst | ✅ | Risk scores, anomaly charts |
| Alerts | `Alerts.jsx` | analyst | ✅ | Alert list + ack |
| Incidents | `Incidents.jsx` | analyst | ✅ | SOC case list |
| Incident Detail | `IncidentDetail.jsx` | analyst | ⚠️ | PDF export broken (B1) |
| Hunt | `Hunt.jsx` | analyst | ✅ | NLP threat search |
| Storage | `Storage.jsx` | all | ⚠️ | Presigned URL bug (B4) |
| File Scan History | `FileScanHistory.jsx` | all | ❓ | Purpose unverified |
| Heatmap | `Heatmap.jsx` | team_lead | ✅ | Dept risk heatmap |
| Assets | `Assets.jsx` | manager | ✅ | Crown Jewel registry |
| Connectors | `Connectors.jsx` | manager | ✅ | Third-party integrations |
| Audit | `Audit.jsx` | manager | ✅ | Immutable audit trail |
| Settings | `Settings.jsx` | hod | ✅ | Platform settings |
| User Profile | `UserProfile.jsx` | all | ✅ | Personal profile |
| User Management | `UserManagement.jsx` | admin | ✅ | Full user CRUD |
| Agent Download | `AgentDownload.jsx` | - | ❓ | Electron agent download |
| Reports | `Reports.jsx` | - | ❓ | Depth unverified |

---

## ML Artifacts Status (All Verified Present)

| File | Purpose | Status |
|------|---------|--------|
| `xgb_model.pkl` | Trained XGBoost classifier | ✅ Present |
| `xgb_scaler.pkl` | XGBoost feature scaler | ✅ Present |
| `lstm_model.keras` | Trained LSTM Autoencoder | ✅ Present |
| `lstm_scaler.pkl` | LSTM feature scaler | ✅ Present |
| `lstm_threshold.json` | Reconstruction error threshold | ✅ Present |
| `isolation_forest_retrained.pkl` | Trained Isolation Forest | ✅ Present |
| `if_scaler_retrained.pkl` | Isolation Forest scaler | ✅ Present |
| `feature_columns.json` | Ordered 13 CERT feature list | ✅ Present |

---

## What Needs Verification Next

1. Read `backend/tests/*.py` to confirm which files have real test cases vs. are empty (B6)
2. Read `reports.py` and `Reports.jsx` to confirm Reports feature completeness
3. Read `retrain.py` and `retrain_service.py` to confirm Retrain feature completeness
4. Read `agent.py` and `AgentDownload.jsx` to confirm Agent management completeness
5. Read `FileScanHistory.jsx` to understand its purpose and status

---

## Upcoming Work (Pending Owner Prioritization)

| Task | Priority | Bug Reference |
|------|----------|--------------|
| Fix PDF export crash | High | B1 |
| Fix CORS configuration | High | B2 |
| Fix JWT secret default | High | B3 |
| Fix MinIO presigned URL hardcoding | Medium | B4 |
| Address synthetic data fallback | Medium | B5 |
| Verify and complete test suite | Medium | B6 |

---

*Last updated: 2026-11-16 | Approved by: Abdul Moueed*
