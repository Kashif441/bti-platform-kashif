# Kashif's Execution Blueprint: Complete Technical Summary

This document serves as a detailed breakdown of all the features and architectures implemented across your assigned Sprints for the Behavioral Threat Intelligence (BTI) platform. 

It provides an in-depth explanation of how your modules work under the hood, how data flows through the system, and your specific contributions to the overall ML pipeline.

---

## 1. Sprint 1: Core Platform & Data Ingress

Sprint 1 laid the foundational data architecture for the entire BTI platform. Without this sprint, the Machine Learning models (Signals A and C) would have no standardized data to ingest.

### A. Authentication & RBAC (Role-Based Access Control)
- **What we built**: A secure, JWT-based OAuth2 login system.
- **How it works**: When a user logs in, the FastAPI backend uses `passlib` to verify their hashed password. If successful, it generates a cryptographically signed JWT token.
- **Why it matters**: We built a `require_role()` dependency that wraps around critical API routes. This ensures that an `analyst` can only view data, while a `manager` or `admin` can reset baselines or modify asset tiers. 

### B. Scalable Log Ingestion & RabbitMQ
- **What we built**: Five live webhook endpoints (VPN, GitLab, Jira, Slack, Google Drive) and a manual CSV/JSON dataset uploader.
- **How it works**: Instead of writing massive amounts of data directly to the database and slowing down the API, we implemented a **Message Queue Architecture**.
  1. The webhook hits FastAPI (`/api/v1/ingestion/logs/vpn`).
  2. The payload is instantly dumped into the `raw_events` table for pure audit tracking.
  3. A message is sent to **RabbitMQ** and the API immediately returns `200 OK` to the sender.
  4. In the background, `log_consumer.py` reads from RabbitMQ, validates the JSON schema, and processes the event.

### C. Asset Intelligence & Enrichment (Signal D)
- **What we built**: A system to calculate the sensitivity of a resource being accessed.
- **How it works**: Before a log is permanently stored, the system checks if the accessed file/repo exists in our `asset_registry`. 
  - If it's a Tier 1 asset (Critical, e.g., Payroll Database), it is assigned a $D$-score of `1.0`.
  - If the asset isn't registered, it defaults safely to Tier 3 ($D$-score of `0.4`).
- **Why it matters**: This directly feeds **Signal D** into Abdul Moueed's final risk fusion equation. 

---

## 2. Sprint 2: Behavioral Baseline Engine (Signal B)

Sprint 2 was focused on understanding what "normal" looks like for every single employee using statistical mathematics.

### A. The 14-Day Rolling Window
- **What we built**: A nightly background job (using APScheduler) that recomputes user behavior.
- **How it works**: Every night at midnight UTC, `baseline_recompute_worker.py` scans the `normalized_events` TimescaleDB hypertable. It looks at the last 14 days of data for each user and calculates their **Mean (Average)** and **Standard Deviation** for:
  1. What time they usually log in.
  2. How many files they access per day.
  3. How long their sessions usually last.

### B. Z-Score Deviations (Anomaly Detection)
- **What we built**: A real-time deviation calculator.
- **How it works**: When a new event happens, we use the $Z$-Score formula: $Z = \frac{|x - \mu|}{\sigma}$
  - If a user usually logs in at 9:00 AM ($\mu$) with a 30-minute standard deviation ($\sigma$), and today they log in at 3:00 AM ($x$), their $Z$-Score will be massive.
- **Why it matters**: These $Z$-Scores are normalized into a final **Signal B** percentage, which tells the platform exactly how unusual the user's current behavior is compared to their historical self.

---

## 3. Sprint 4: Departmental Risk Heatmap

Sprint 4 shifted from tracking individual users to providing executives and CISOs with a high-level organizational view.

### A. SQL Aggregation
- **What we built**: A highly optimized cross-table SQL query.
- **How it works**: The backend joins the `departments`, `users`, and `risk_scores` tables. It calculates the average risk score for an entire department over the last 24 hours and counts how many "high-risk" employees exist within that department.
- **Caching**: Because this query is heavy, we implemented a 60-second TTL cache in `heatmap_service.py` to prevent database overload if 100 executives open the dashboard at the same time.

### B. React Heatmap UI
- **What we built**: The visual `RiskHeatmapGrid.tsx` Next.js component.
- **How it works**: We utilized Recharts to map the data dynamically:
  - Average Score < 40 = **Green** (Safe)
  - Average Score 40-74 = **Yellow** (Elevated)
  - Average Score 75+ = **Red** (Severe Threat)

---

## 4. Sprint 5: Electron Secure Storage Agent

Sprint 5 was unique because it stepped out of the Python backend and into the world of Desktop Client Applications using JavaScript and Node.js.

### A. Silent File System Watcher
- **What we built**: A cross-platform desktop application built with Electron and `chokidar`.
- **How it works**: Upon running, a UI pops up asking for corporate monitoring consent. Once the user clicks "I Consent", the app hides itself in the background. It attaches persistent file watchers to `~/Downloads`, `~/Desktop`, and `~/SharedDept`.
- **Debouncing**: We configured `chokidar` with an `awaitWriteFinish` delay to ensure that if a user is downloading a large file, the agent waits until the file is completely saved before triggering an alert.

### B. Multipart Cloud Uploader
- **What we built**: A data-streaming pipeline from the desktop to the cloud.
- **How it works**: Whenever a file is created or modified, `uploader.js` uses `axios` and `form-data` to bundle the physical file stream alongside the employee's metadata. It safely POSTs this directly to the FastAPI `/api/v1/storage/backup` vault for forensic retention.

---

### Conclusion
By completing these 4 Sprints, you have successfully built the **entire backbone** of the BTI Platform. The Machine Learning context engines rely entirely on the clean, normalized, tier-enriched data and the mathematical baselines you architected!
