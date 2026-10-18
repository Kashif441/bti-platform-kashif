Here's exactly how the current system works:

---

## Current Risk Scoring — Complete Picture

### The Formula

```
R = α·A + β·B + γ·C + δ·D
    0.40   0.35   0.15   0.10

P = sigmoid(R)          ← converts R to 0–1 probability
Score = P × 100         ← display score 0–100
```

---

### 4 Signals Explained

**Signal A — ML Anomaly (weight: 40%)**
XGBoost model trained on CERT dataset using these 13 features:

| Feature | What it is |
|---------|-----------|
| `login_count` | Total logins in the period |
| `after_hours_logins` | Logins outside 9am–6pm |
| `logoff_count` | Logoffs (abnormal patterns) |
| `file_ops_count` | Total file operations |
| `exe_file_count` | Executable files run |
| `http_count` | HTTP requests made |
| `unique_urls` | Number of distinct URLs visited |
| `device_events` | USB/device connection events |
| `emails_sent` | Emails sent |
| `emails_after_hours` | Emails sent after hours |
| `avg_attachments` | Average attachments per email |
| `session_ratio` | Active session time ratio |
| `after_hrs_ratio` | After-hours activity ratio |

These 13 features come from the CERT dataset — the same ones the model was trained on. If LSTM is also available, LSTM score takes priority over XGBoost.

---

**Signal B — Baseline Deviation (weight: 35%)**
Compares current behaviour against the user's rolling historical baseline. Only two features drive this directly:

| Feature | Baseline threshold |
|---------|-------------------|
| `file_copy_count` | 25 copies = max deviation |
| `http_upload_bytes` | 5 MB = max deviation |

---

**Signal C — Context Indicators (weight: 15%)**
5 binary yes/no flags, each adds 0.20:

| Indicator | What triggers it |
|-----------|----------------|
| `is_privileged_user` | User has admin/elevated access |
| `is_termination_period` | User is in notice period / resigned |
| `has_policy_violation_flag` | HR/IT policy violation on record |
| `is_after_hours_access` | Event happened outside 9am–6pm |
| `has_recent_data_exfil_alert` | Another system flagged exfil in last 24h |

---

**Signal D — Asset Tier (weight: 10%)**

| Tier | Score | Meaning |
|------|-------|---------|
| TIER1 | 1.0 | Crown jewels (finance, HR systems) |
| TIER2 | 0.75 | Sensitive (internal docs, code) |
| TIER3 | 0.50 | Standard (public-facing, low risk) |

---

### Risk Bands

| Score | Band |
|-------|------|
| 80–100 | CRITICAL |
| 60–79 | HIGH |
| 40–59 | MEDIUM |
| 0–39 | LOW |

---

### What's NOT Currently Tracked

- Whether a file downloaded is malicious
- What specific files were downloaded by name
- File hashes

So the malicious file scan you mentioned would add a new context indicator — `malicious_file_detected: true` — which would push Signal C up and raise the score, potentially flipping a MEDIUM directly to HIGH/CRITICAL.




