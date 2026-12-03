# 🚀 BTI Platform - Day 14 Sprint Guide (PATCHED)
**Date:** 2026-09-26 (Day 14 of 15)
**Phase:** Phase 4 - Frontend/Backend Integration Testing
**Theme:** End-to-End Verification + Demo Recording + Bug Fixing
**Branch:** `feature/frontend-core` → merge to `main`

> **Patches vs original:** Added step-by-step Zara scenario screenshot guide · Real timeline data mapping fix for `UserProfile.jsx` · Full 6-minute end-to-end demo script with timestamps · Proper deliverables table · Vite/JSX compatible (removed Next.js references)

---

## 🎯 Day 14 Goal & Overview

Day 14 is the **full-system integration testing day**. All features are built - now we verify they work together end-to-end with real data flowing from the backend through the frontend.

**Success condition:** The complete Zara Ahmed insider threat scenario must run through the UI without any manual backend calls.

By end of Day 14:
1. **Full Stack Integration Test (Kashif):** `docker-compose up` → CERT import → synthetic events → all dashboards update correctly.
2. **Zara Scenario UI Demo (Moueed):** Run the full threat scenario through the browser and screenshot/record the flow.
3. **M9 File Vault + Alert Escalation Test (Hamza):** Employee drops file → Electron upload → vault visible in UI → unacknowledged alert escalates after 10 min.

---

## 👥 Day 14 Tasks

### Pre-Test: Start Everything

```bash
# Terminal 1: Backend
docker-compose up -d
cd backend && alembic upgrade head
uvicorn app.main:app --reload --port 8000

# Terminal 2: Frontend
cd frontend && npm run dev
# Opens at http://localhost:5173
```

---

## 👤 Kashif's Tasks - Full Integration Test

### Task 1: CERT Import & Synthetic Event Pipeline

```bash
# 1. Import CERT v4.2 dataset
curl -X POST http://localhost:8000/api/v1/ingestion/cert-dataset/import

# 2. Publish Zara Ahmed's synthetic VPN anomaly event
curl -X POST http://localhost:8000/api/v1/ingestion/logs/vpn \
  -H "Content-Type: application/json" \
  -d '{
    "user_id": 101,
    "username": "zara.ahmed",
    "department": "Finance",
    "timestamp": "2026-09-26T02:04:00Z",
    "source_ip": "192.168.99.201",
    "is_new_device": true,
    "device_mac": "AA:BB:CC:DD:EE:FF",
    "access_tier": 1,
    "file_copies": 35,
    "http_upload_bytes": 230686720,
    "is_after_hours": true
  }'

# 3. Wait ~10 seconds for pipeline to process, then verify:
curl http://localhost:8000/api/v1/risk/scores/101/latest
# Expected: risk_band = "CRITICAL", display_score = 97 (or similar)
```

### Task 2: Frontend Dashboard Verification

Open `http://localhost:5173` and verify each page:

| Page | URL | What to Check |
|---|---|---|
| Dashboard | `/dashboard` | Finance dept tile shows RED (high score) |
| User Profile | `/users/101` | Risk gauge shows **97 CRITICAL** |
| UBA Charts | `/users/101` | Anomaly timeline spike at 02:00, SHAP bars populated |
| Incidents | `/incidents` | New CRITICAL incident appears in list |
| Alerts | `/alerts` | Email/Slack alert card appears within 15s |
| Audit Log | `/audit` | Full chain: `anomaly_detected → alert_dispatched → incident_created` |
| Heatmap | `/heatmap` | Finance tile shows red |

### Task 3: `alembic upgrade head` Clean Test

```bash
# Drop and recreate the DB from scratch to verify migrations
docker-compose down -v
docker-compose up -d postgres
cd backend
alembic upgrade head
# Should apply all 10+ migrations cleanly with no errors
```

### Task 4: Bug Fix Log

Create `docs/day14_bugs.md` and record any bugs found:
```markdown
# Day 14 Bug Log
| Time | Bug | Module | Fix Applied | Status |
|---|---|---|---|---|
| | | | | |
```

---

## 👤 Moueed's Tasks - Zara Scenario Demo Recording

### Task 1: Run the Full Zara Scenario Through the UI

Follow this exact flow and take screenshots at each step:

```
Step 1: Go to http://localhost:5173/login
        → Login as: analyst / password
        → Screenshot: Login page

Step 2: Navigate to http://localhost:5173/dashboard
        → Verify: Finance dept tile is RED
        → Screenshot: Dashboard with red Finance tile

Step 3: Navigate to http://localhost:5173/users/101
        → Verify: Risk gauge shows 97 CRITICAL
        → Verify: Anomaly Timeline shows spike at 2:00 AM
        → Screenshot: Full UBA profile page

Step 4: Click on SHAP Waterfall chart
        → Hover over "http_upload_bytes" bar (highest risk factor)
        → Screenshot: Tooltip showing "Impact: 0.42, Observed: 220 MB"

Step 5: Submit True Positive verdict
        → Type note: "Confirmed exfiltration - payroll data breach"
        → Click "True Positive - Confirm Threat"
        → Screenshot: Confirmation shown

Step 6: Navigate to http://localhost:5173/incidents
        → Find Zara's incident (CRITICAL, OPEN)
        → Click "View →"
        → Screenshot: Incident detail with MITRE TTPs

Step 7: Navigate to http://localhost:5173/alerts
        → Acknowledge Zara's alert
        → Screenshot: Alert removed from inbox
```

### Task 2: Fix Any UBA Page Data-Flow Bugs

If the SHAP data or anomaly timeline is not loading from the real backend (only showing mock data), update `UserProfile.jsx` to fall back gracefully:

```jsx
// Ensure useEffect correctly handles the real API response shape:
useEffect(() => {
  setPageLoading(true);
  api.get(`/explain/${userId}`)
    .then(r => {
      setExplainData(r.data);
      // Backend returns: { plain_language_summary, top_reasons, risk_score_id, ... }
    })
    .catch(() => setExplainData(null))
    .finally(() => setPageLoading(false));
}, [userId]);
```

Also update the anomaly timeline to fetch real data and map fields correctly:
```jsx
// Add this fetch for real timeline data
const [timelineData, setTimelineData] = useState(DEFAULT_TIMELINE);

useEffect(() => {
  api.get(`/anomaly/scores/${activeUser}/timeline`)
    .then(r => {
      if (r.data && r.data.length > 0) {
        setTimelineData(r.data.map(d => ({
          timestamp: new Date(d.timestamp).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }),
          isolationForestScore: d.isolation_forest_score || 0,
          lstmScore: d.lstm_score || 0,
          fusedSignalA: d.signal_a || 0,
        })));
      }
    })
    .catch(() => {}); // Keep mock on failure
}, [activeUser]);

// Use timelineData instead of DEFAULT_TIMELINE in JSX
```

---

## 👤 Hamza's Tasks - M9 File Vault & Alert Escalation

### Task 1: File Vault End-to-End Test

```
1. Launch Electron agent on your machine:
   cd electron-agent && npm start

2. Drop a test file into the monitored Downloads folder.

3. Open http://localhost:5173/storage
   → Verify: uploaded file appears in the vault within 5 seconds

4. Click Download → presigned URL opens in new tab

5. Open http://localhost:5173/audit
   → Verify: audit log shows:
     - actor: "user:<username>", action: "file_uploaded"
     - actor: "system:m9", action: "s3_backup_confirmed"
```

### Task 2: Alert Escalation Test

```
1. Create a CRITICAL alert (via the Zara synthetic event)

2. DO NOT acknowledge it in the alerts inbox

3. Wait 10 minutes

4. Verify (check logs or Slack):
   - APScheduler escalation job fired
   - Slack message sent with "ESCALATION: Unacknowledged CRITICAL alert"
   - (If auto-suspension is wired): Check that user 101 status changed to "suspended"
```

### Task 3: Incident PDF Export Verification

```
1. Navigate to http://localhost:5173/incidents/1
2. Click "Export Evidence PDF"
3. Verify: PDF downloads with:
   - Case details (user, severity, timestamps)
   - MITRE ATT&CK TTPs
   - Audit chain
```

---

## 🧪 End-of-Day Full System Demo Script

The **end of Day 14 demo** should show this complete flow to the team:

```
00:00 - Login as analyst at /login
00:30 - Show Executive Dashboard - Finance dept RED, 7 high-risk users
01:00 - Navigate to /users/101 (Zara Ahmed)
01:30 - Risk gauge: 97 CRITICAL
02:00 - Zoom into Anomaly Timeline - spike at 2:00 AM
02:30 - Zoom into SHAP chart - http_upload_bytes dominant factor
03:00 - Navigate to /incidents - CRITICAL incident for Zara visible
03:30 - Open incident detail - MITRE TTPs T1078, T1005, T1048.003
04:00 - Navigate to /alerts - unacknowledged alert card
04:30 - Acknowledge alert → card disappears
05:00 - Navigate to /audit - full chain logged
05:30 - Navigate to /storage (login as manager) - show uploaded files
06:00 - Navigate to /heatmap - Finance tile is RED
```

---

## 🏁 Day 14 Deliverables Checklist

| Track | Deliverable | Acceptance Criteria |
|:---:|---|---|
| **K** | Full integration test | CERT import + synthetic event → pipeline → risk score 97 in DB |
| **K** | Clean migration test | `alembic upgrade head` from scratch - no errors |
| **K** | Frontend dashboard sync | All 6 pages showing real data from the backend |
| **K** | `docs/day14_bugs.md` | Bug log created (even if empty) |
| **M** | Zara scenario screenshots | 7 screenshots from login → audit log chain |
| **M** | Real timeline data | `AnomalyTimeline` fetches from `/anomaly/scores/:id/timeline` |
| **M** | SHAP real data | SHAP chart displays live data when backend available |
| **H** | M9 file vault test | File drop → Storage page update within 5s |
| **H** | Alert escalation | Unacked critical alert → Slack escalation after 10 min |
| **H** | Incident PDF export | PDF downloads from Evidence Export button |
| **All** | Demo rehearsal | 6-minute end-to-end demo flows without errors |
