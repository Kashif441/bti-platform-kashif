# Electron Agent Data Flow — BTI Platform

## Overview

The Electron Agent is installed on every employee's Windows machine. It silently collects behavioral signals and ships them to the BTI backend for ML-based insider threat detection.

---

## Full Flow Diagram

```mermaid
flowchart TD
    subgraph EMPLOYEE["🖥️ Employee Machine (Windows)"]
        CONSENT["Consent Screen\n(consent.html)\nUser agrees to monitoring policy"]
        TRAY["System Tray\n(runs silently in background)"]

        subgraph MONITORS["Active Monitors (start after consent)"]
            WATCHER["📁 File Watcher\nchokidar watches:\n- Downloads\n- Desktop\n- Documents\nDetects NEW files only"]
            USB["🔌 USB Monitor\nDetects USB device\ninsertion/removal events"]
            VPN["🔒 VPN Monitor\nDetects VPN\nconnection changes"]
            GMAIL["📧 Gmail Poller\n(Python subprocess)\nPolls SENT folder\nevery 5 minutes"]
            FEAT["⚙️ Feature Collector\nPowerShell queries\nWindows Event Log\nevery 60 seconds"]
        end

        subgraph FEATURES["13 CERT v4.2 Behavioral Features"]
            F1["login_count\nafter_hours_logins\nlogoff_count\nsession_ratio\nafter_hrs_ratio"]
            F2["file_ops_count\nexe_file_count\ndevice_events"]
            F3["http_count\nunique_urls\nemails_sent\nemails_after_hours\navg_attachments"]
        end

        HEARTBEAT["💓 Heartbeat\nSends feature snapshot\nevery 60 seconds"]
        SHUTDOWN["🔴 Shutdown Event\nSent on quit/logoff/restart\n(synchronous curl)"]
    end

    subgraph NETWORK["🌐 Network Layer"]
        API1["POST /api/v1/ingestion/events\n(heartbeat + file events)"]
        API2["POST /api/v1/storage/backup\n(file upload — multipart)"]
    end

    subgraph BACKEND["⚙️ BTI Backend (FastAPI + Docker)"]
        INGEST["Ingestion Endpoint\nValidates payload\nPushes to queue"]
        RABBIT["RabbitMQ\nQueue: raw_events"]
        WORKER["Pipeline Worker\nConsumes queue messages"]

        subgraph ML["ML Pipeline"]
            IF["Isolation Forest\n(AUROC 0.8813)\nCERT r6.2\nAnomaly flag"]
            LSTM["LSTM Autoencoder\n(AUROC 0.8048)\nCERT r6.2\nReconstruction error"]
            XGB["XGBoost\n(AUROC 0.7941)\nCERT r4.2\nRisk probability"]
        end

        RISK["Risk Engine\nCombines IF + LSTM + XGBoost\ninto composite signal_a score\n(0.0 to 1.0)"]
        SCORE["Risk Score\nstored in PostgreSQL\ndisplay_score = 0-100\nrisk_band: LOW/MEDIUM/HIGH/CRITICAL"]
        ALERT["Alert Generated\nif score exceeds threshold\nor anomaly detected"]
        MINIO["MinIO Object Storage\nBackup files stored\ns3://bti-backups/"]
        BASELINE["UserBaseline Update\nRolling 30-day behavioral\nbaseline per user"]
    end

    subgraph ADMIN["🖥️ Admin Panel (React)"]
        DASH["Dashboard\n- Active alerts count\n- Open incidents\n- At-risk users\n- Model precision (live)"]
        USERP["User Profile\n- Risk score timeline\n- Anomaly scores\n- Peer group comparison\n- Behavioral baseline"]
        ALERTS["Alerts Page\n- All generated alerts\n- Analyst can Acknowledge\n- Creates incident"]
        INCIDENT["Incident Management\n- OPEN → INVESTIGATING\n→ CONTAINED → RESOLVED\n- Full audit trail"]
        STORAGE["Storage Vault\n- Browse backed-up files\n- Download for forensics"]
        FEEDBACK["Analyst Feedback\n- Mark TRUE POSITIVE\n- Mark FALSE POSITIVE\n- Feeds retrain pipeline"]
        RETRAIN["ML Retrain Panel\n- Manual trigger\n- Weekly auto (Sun 02:00 UTC)\n- AUROC trend chart\n- Rollback support"]
    end

    CONSENT --> TRAY
    CONSENT --> MONITORS
    FEAT --> F1 & F2 & F3
    F1 & F2 & F3 --> HEARTBEAT
    GMAIL --> F3
    WATCHER -->|"new file detected"| API1
    WATCHER -->|"backup file"| API2
    USB -->|"device event"| API1
    VPN -->|"vpn event"| API1
    HEARTBEAT --> API1
    SHUTDOWN --> API1

    API1 --> INGEST
    API2 --> MINIO
    INGEST --> RABBIT
    RABBIT --> WORKER
    WORKER --> IF & LSTM & XGB
    IF & LSTM & XGB --> RISK
    RISK --> SCORE
    RISK --> BASELINE
    SCORE -->|"high score"| ALERT
    ALERT --> ALERTS

    MINIO --> STORAGE
    SCORE --> USERP
    SCORE --> DASH
    ALERT --> DASH
    BASELINE --> USERP
    ALERTS --> INCIDENT
    INCIDENT --> FEEDBACK
    FEEDBACK -->|"label overrides"| RETRAIN
    RETRAIN -->|"retrained weights"| ML
```

---

## Step-by-Step Real World Deployment

### Step 1 — Agent Installed on Employee Machine
- IT deploys the Electron `.exe` installer on every campus Windows machine
- On first launch, the **consent screen** appears asking the user to agree to monitoring
- User clicks **"I Agree"** — agent minimizes to system tray and starts silently

### Step 2 — Monitors Start Simultaneously

| Monitor | What It Watches | How Often |
|---|---|---|
| File Watcher | Downloads, Desktop, Documents | Real-time (on every new file) |
| USB Monitor | USB device plug/unplug | Real-time (OS event) |
| VPN Monitor | VPN connection state | Real-time (network change) |
| Gmail Poller | Gmail SENT folder | Every 5 minutes |
| Feature Collector | Windows Event Log (4624, 4634, 4663, 4688) | Every 60 seconds (cached) |

### Step 3 — Feature Collection (PowerShell)

The Feature Collector runs a PowerShell script against the **Windows Security Event Log** to extract 13 behavioral features matching the CERT v4.2 insider threat dataset:

- **Login/logoff counts** — Event IDs 4624 and 4634
- **After-hours logins** — logins before 08:00 or after 18:00
- **File operations** — Event ID 4663 (File System Object Access)
- **Executable launches** — Event ID 4688 (Process Creation)
- **USB/device events** — DriverFrameworks Operational log
- **Browser activity** — Chrome/Edge history SQLite (http_count, unique_urls)
- **Email activity** — Gmail Poller Python script (emails_sent, after_hours, attachments)

Fallback: if Security log is not accessible (no admin rights), a non-admin fallback collects partial data from process list and uptime.

### Step 4 — Heartbeat Sent to Backend (Every 60 Seconds)

```json
POST /api/v1/ingestion/events
{
  "user_id": "john.doe",
  "event_type": "system_activity",
  "action": "DAILY_AGGREGATE",
  "features": {
    "login_count": 3,
    "after_hours_logins": 1,
    "file_ops_count": 47,
    "exe_file_count": 12,
    "device_events": 2,
    "emails_sent": 5,
    ...
  },
  "context_indicators": {
    "is_after_hours_access": false,
    "has_recent_data_exfil_alert": false
  }
}
```

### Step 5 — File Detected: Two Things Happen

When a new file appears in Downloads/Desktop/Documents:

1. **Risk event** is sent to `/ingestion/events` with `event_type: file_access`
2. **File is uploaded** to MinIO via `/storage/backup` (multipart form upload)
   - Stored as `s3://bti-backups/<user_email>/<filename>`
   - Accessible later from the Storage Vault in the admin panel

Executables (`.exe`, `.bat`, `.ps1`, etc.) are flagged as `TIER1` (higher risk).

### Step 6 — Backend ML Pipeline

```
RabbitMQ (raw_events queue)
        ↓
  Pipeline Worker
        ↓
  ┌─────────────────────────────────────┐
  │ Isolation Forest  → anomaly flag    │
  │ LSTM Autoencoder  → reconstruction  │
  │ XGBoost           → risk prob       │
  └─────────────────────────────────────┘
        ↓
  Risk Engine → composite signal_a (0.0–1.0)
        ↓
  display_score (0–100) + risk_band
        ↓
  PostgreSQL (risk_scores table)
```

If `signal_a >= threshold` → **Alert created automatically**

### Step 7 — Admin Sees It in the Panel

- **Dashboard** shows live alert count, at-risk users, model precision
- **User Profile** shows risk score timeline, anomaly breakdown, peer comparison
- **Alerts Page** lists all generated alerts — analyst clicks **Acknowledge** to start investigation
- Acknowledged alert → **Incident created** (OPEN status)

### Step 8 — Incident Lifecycle

```
OPEN → INVESTIGATING → CONTAINED → RESOLVED
                                 → DISMISSED
```

- Every status change writes an **audit log** (who changed it, when, what case)
- Auto-suspension timer runs while status is OPEN; pauses at INVESTIGATING

### Step 9 — Analyst Feedback Loop

- On the User Profile page, analyst marks the risk verdict:
  - **True Positive** → confirmed insider threat
  - **False Positive** → benign user, flag incorrect
- These verdicts are stored in the `analyst_feedback` table
- The **Dashboard** shows live model precision based on all verdicts
- When ML retrain runs → analyst verdicts override pseudo-labels (highest-quality labels)

### Step 10 — ML Retrain (Closes the Loop)

- Triggered manually from Settings page OR automatically every **Sunday at 02:00 UTC**
- Collects recent feature data + analyst verdict overrides
- Retrains XGBoost and LSTM on combined data
- Evaluates new AUROC — only swaps model if AUROC improves
- Logs result to `retrain_log` table — admin can rollback to previous version

---

## Shutdown Handling

When the employee shuts down, restarts, or logs off Windows:

```
app.on('before-quit')  → tray Quit button
app.on('session-end')  → Windows shutdown/restart/logoff
        ↓
Synchronous curl POST /ingestion/events
{
  "event_type": "AGENT_SHUTDOWN",
  "action": "GRACEFUL_SHUTDOWN"
}
```

Uses synchronous `execSync` because Windows gives very little time on session-end — async would be killed before completing.

---

## Real World Deployment Checklist

| Task | Who |
|---|---|
| Enable Windows Security Audit Policy (`auditpol`) | IT Admin (once per machine) |
| Set `BTI_API_URL` env var to backend server IP | IT Admin |
| Set `BTI_USER_EMAIL` env var to user's BTI login | IT Admin |
| Install Electron agent `.exe` via Group Policy / MDM | IT Admin |
| User consents on first launch | Employee |
| Backend Docker Compose running on server | DevOps |
| PostgreSQL + Redis + RabbitMQ + MinIO running | DevOps |
