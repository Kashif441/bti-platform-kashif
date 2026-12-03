# BTI Platform - Known Issues

All entries in this file are **confirmed from actual source code inspection** unless marked [UNVERIFIED].
Do not remove an entry without verifying the fix was applied and tested.

---

## Open Bugs

### B1 - PDF Export Crash (Critical)
- **File:** `backend/app/api/v1/endpoints/incidents.py` (~line 443)
- **Symptom:** Calling the PDF export endpoint raises `ImportError` immediately
- **Root Cause:** `_synthetic_fallback` is imported but does not exist in the module
- **Impact:** Any analyst attempting to export an incident PDF gets a 500 Internal Server Error
- **Recommended Fix:** Remove the bad import line. Verify the PDF generation logic uses the correct function name.
- **Status:** Open
- **Discovered:** 2026-11-16 (audit)
- **Fixed:** -

---

### B2 - CORS Misconfiguration (Critical)
- **File:** `backend/app/main.py`
- **Symptom:** Browsers block credentialed requests (login, authenticated API calls) in some configurations
- **Root Cause:** `allow_origins=["*"]` and `allow_credentials=True` cannot be used together. This violates the browser CORS spec - browsers reject this combination.
- **Impact:** Authentication may fail for users in certain network configurations or browsers. This will definitely fail in any production deployment.
- **Recommended Fix:** Replace `"*"` with an explicit list of allowed origins.
  - Dev: `["http://localhost:5173"]`
  - Prod: `["https://your-production-domain.com"]`
  - Use `CORS_ORIGINS` env var from config.
- **Status:** Open
- **Discovered:** 2026-11-16 (audit)
- **Fixed:** -

---

### B3 - Insecure JWT Secret Default (Critical)
- **File:** `backend/app/core/config.py` (~line 25)
- **Symptom:** If `JWT_SECRET_KEY` is not set in the environment, the app starts with `"changeme"` as the JWT signing key
- **Root Cause:** Pydantic Settings default value not enforced as required
- **Impact:** Any deployment where `.env` is not configured properly has completely compromised authentication. Anyone can forge JWT tokens.
- **Recommended Fix:** Remove the default value entirely. Set the field as required in Pydantic Settings so the app fails to start if the secret is missing.
- **Status:** Open
- **Discovered:** 2026-11-16 (audit)
- **Fixed:** -

---

### B4 - Hardcoded localhost in MinIO Presigned URLs (High)
- **File:** `backend/app/api/v1/endpoints/storage.py`
- **Symptom:** Presigned download/upload URLs contain `localhost:9000` regardless of environment
- **Root Cause:** MinIO client initialized with hardcoded `localhost:9000` instead of reading `MINIO_ENDPOINT` from config
- **Impact:** File upload and download in the evidence vault (M9) fails completely in any deployed environment - staging, production, or a teammate's machine
- **Recommended Fix:** Replace the hardcoded value with `settings.MINIO_ENDPOINT`
- **Status:** Open
- **Discovered:** 2026-11-16 (audit)
- **Fixed:** -

---

### B5 - Synthetic/Fake Risk Data Served to Analysts (High)
- **File:** `backend/app/api/v1/endpoints/risk.py` (~line 199)
- **Symptom:** Risk endpoint returns `is_synthetic: True` in the response with fabricated risk scores
- **Root Cause:** Fallback logic silently generates synthetic data when real risk scores are unavailable
- **Impact:** Analysts may make threat-response decisions based on fabricated data without knowing it
- **Recommended Fix:** Either surface a clear warning in the UI when `is_synthetic: True`, or return a proper empty/404 response instead of synthetic data
- **Status:** Open
- **Discovered:** 2026-11-16 (audit)
- **Fixed:** -

---

## Unverified / Needs Investigation

### B6 - Test File Content [UNVERIFIED]
- **Location:** `backend/tests/` - 17+ test files
- **Report:** Initial audit reported all test files empty. Subsequent directory listing shows 17+ files including `test_zara_scenario.py`, `test_risk_regression.py`, `test_ml_inference.py`, `test_day10.py`, `test_day12.py`, `test_day13.py` - suggesting some may have real content.
- **Action Needed:** Read each test file and verify which have actual test cases vs. empty/placeholder content
- **Status:** Unverified
- **Discovered:** 2026-11-16

---

## Resolved Bugs

*(None yet - update this section when a bug above is confirmed fixed and tested)*

### Template for resolved entry:
```
### B[n] - [Title] (RESOLVED)
- **Fixed in:** [commit hash or date]
- **Fix summary:** [what was changed]
- **Verified by:** [how it was tested]
- **Resolved:** [date]
```

---

*Last updated: 2026-11-16 | Approved by: Abdul Moueed*
