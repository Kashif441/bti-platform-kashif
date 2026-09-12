# BTI — Pre-Sprint Setup Guide
**Complete environment setup before Day 1 begins**
All three developers follow this guide individually on their own machines.

---

## PART 1 — Install Prerequisites

### 1.1 — Git

Check if installed:
```powershell
git --version
```
If not installed → Download from: https://git-scm.com/download/win
Use all default options during install.

---

### 1.2 — Python 3.11

Check if installed:
```powershell
python --version
```
You need **Python 3.11** specifically (TensorFlow 2.16 requires it).

If not installed or wrong version:
1. Go to https://www.python.org/downloads/release/python-3119/
2. Download **Windows installer (64-bit)**
3. During install: ✅ check **"Add Python to PATH"**
4. Verify after install:
```powershell
python --version   # Should say Python 3.11.x
pip --version
```

---

### 1.3 — Node.js (LTS)

Check if installed:
```powershell
node --version
npm --version
```
You need **Node.js 20 LTS** (for Next.js 14).

If not installed:
1. Go to https://nodejs.org/en
2. Download **LTS version** (20.x)
3. Install with default options
4. Verify:
```powershell
node --version   # Should say v20.x.x
npm --version    # Should say 10.x.x
```

---

### 1.4 — Docker Desktop

Check if installed:
```powershell
docker --version
docker-compose --version
```
If not installed:
1. Go to https://www.docker.com/products/docker-desktop/
2. Download **Docker Desktop for Windows**
3. Install (requires restart)
4. After restart, open Docker Desktop and wait for it to say **"Engine running"**
5. Verify:
```powershell
docker --version         # Docker version 25.x.x
docker-compose --version # Docker Compose version 2.x.x
docker run hello-world   # Should print "Hello from Docker!"
```

> ⚠️ **WSL2 Required:** Docker Desktop on Windows uses WSL2. If prompted, install WSL2 integration. Run `wsl --install` in PowerShell as Administrator if needed.

---

### 1.5 — VS Code + Extensions

Download VS Code: https://code.visualstudio.com/

Install these extensions (press `Ctrl+Shift+X` in VS Code):

| Extension | Why |
|-----------|-----|
| **Python** (Microsoft) | Python IntelliSense, debugging |
| **Pylance** | Fast Python type checking |
| **Jupyter** (Microsoft) | Run `.ipynb` notebooks inside VS Code |
| **ESLint** | TypeScript/Next.js linting |
| **Prettier** | Code formatting |
| **Tailwind CSS IntelliSense** | Autocomplete for Tailwind classes |
| **Thunder Client** | Test REST APIs without Postman |
| **GitLens** | Better Git history inside VS Code |
| **Docker** (Microsoft) | Manage containers from VS Code |
| **Remote - WSL** | If using WSL2 |

---

## PART 2 — GitHub Repository Setup

### 2.1 — Create the Repo (Kashif does this, others fork/clone)

1. Go to https://github.com and log in
2. Click **"New repository"**
3. Settings:
   - Repository name: `bti-platform`
   - Description: `Behavioral Threat Intelligence — SME-Focused Risk, Threat and Detection Platform`
   - Visibility: **Private**
   - ✅ Add a README file
   - ✅ Add .gitignore → select **Python**
4. Click **"Create repository"**

---

### 2.2 — Branch Protection (Kashif sets this up)

1. In the repo, go to **Settings → Branches**
2. Click **"Add branch ruleset"** (or "Add rule")
3. Branch name pattern: `main`
4. Enable:
   - ✅ Require a pull request before merging
   - ✅ Require at least 1 approval
   - ✅ Do not allow bypassing the above settings
5. Click **Save**

---

### 2.3 — Add All Three Developers as Collaborators

1. Go to **Settings → Collaborators and teams**
2. Click **"Add people"**
3. Add Moueed and Hamza's GitHub usernames
4. They each accept the invitation via email

---

### 2.4 — Add `.gitignore` entries

The Python `.gitignore` from GitHub misses a few things. Add these to it:

```
# Secrets
.env
*.env

# Python
__pycache__/
*.py[cod]
*.pyo
venv/
.venv/
*.egg-info/

# ML artifacts (too large for git — use git-lfs or share via drive)
backend/app/ml_artifacts/*.pkl
backend/app/ml_artifacts/*.h5
backend/app/ml_artifacts/*.json

# Next.js
frontend/.next/
frontend/node_modules/
frontend/out/

# Electron
electron-agent/node_modules/

# Data (CERT dataset is too large for git)
data/cert_dataset/

# Jupyter
.ipynb_checkpoints/
ml/notebooks/.ipynb_checkpoints/

# OS
.DS_Store
Thumbs.db
```

---

### 2.5 — Clone the Repo (Everyone does this)

```powershell
# Navigate to where you want the project
cd C:\Users\YourName\Projects   # or wherever you prefer

# Clone
git clone https://github.com/YOUR_ORG/bti-platform.git

# Enter the project
cd bti-platform
```

---

### 2.6 — Git Branching Strategy

Each developer works on their own branch:

```powershell
# Kashif
git checkout -b feature/kashif-auth-m1-m2

# Moueed (You)
git checkout -b feature/moueed-m3-m4-m5

# Hamza
git checkout -b feature/hamza-m6-m7-m9
```

At end of each day, push your branch:
```powershell
git add .
git commit -m "Day 1: EDA notebook with 15-feature vector"
git push origin feature/moueed-m3-m4-m5
```

Merge into `main` via Pull Request once a feature is stable and another person has reviewed it.

---

## PART 3 — Create Project Folder Structure

Run this PowerShell script from inside the cloned `bti-platform/` folder:

```powershell
# Make sure you are inside bti-platform/
# Run: cd bti-platform

# Backend directories
$backendDirs = @(
  "backend\app\core",
  "backend\app\models",
  "backend\app\schemas",
  "backend\app\api\v1\endpoints",
  "backend\app\services\ml",
  "backend\app\services\connectors",
  "backend\app\workers",
  "backend\app\ml_artifacts",
  "backend\app\tests",
  "backend\alembic\versions"
)
foreach ($d in $backendDirs) { New-Item -ItemType Directory -Force -Path $d | Out-Null }

# Backend files
$backendFiles = @(
  "backend\app\main.py",
  "backend\app\core\config.py",
  "backend\app\core\database.py",
  "backend\app\core\security.py",
  "backend\app\core\rabbitmq.py",
  "backend\app\models\user.py",
  "backend\app\models\event.py",
  "backend\app\models\asset.py",
  "backend\app\models\baseline.py",
  "backend\app\models\anomaly.py",
  "backend\app\models\risk.py",
  "backend\app\models\incident.py",
  "backend\app\models\alert.py",
  "backend\app\models\audit.py",
  "backend\app\models\storage.py",
  "backend\app\schemas\user_schema.py",
  "backend\app\schemas\event_schema.py",
  "backend\app\schemas\asset_schema.py",
  "backend\app\schemas\baseline_schema.py",
  "backend\app\schemas\anomaly_schema.py",
  "backend\app\schemas\risk_schema.py",
  "backend\app\schemas\incident_schema.py",
  "backend\app\schemas\alert_schema.py",
  "backend\app\schemas\audit_schema.py",
  "backend\app\schemas\storage_schema.py",
  "backend\app\api\__init__.py",
  "backend\app\api\v1\__init__.py",
  "backend\app\api\v1\router.py",
  "backend\app\api\v1\endpoints\auth.py",
  "backend\app\api\v1\endpoints\ingestion.py",
  "backend\app\api\v1\endpoints\assets.py",
  "backend\app\api\v1\endpoints\baseline.py",
  "backend\app\api\v1\endpoints\anomaly.py",
  "backend\app\api\v1\endpoints\risk.py",
  "backend\app\api\v1\endpoints\explain.py",
  "backend\app\api\v1\endpoints\incidents.py",
  "backend\app\api\v1\endpoints\alerts.py",
  "backend\app\api\v1\endpoints\audit.py",
  "backend\app\api\v1\endpoints\heatmap.py",
  "backend\app\api\v1\endpoints\hunt.py",
  "backend\app\api\v1\endpoints\storage.py",
  "backend\app\services\ingestion_service.py",
  "backend\app\services\asset_service.py",
  "backend\app\services\baseline_service.py",
  "backend\app\services\risk_engine.py",
  "backend\app\services\shap_explainer.py",
  "backend\app\services\mitre_mapper.py",
  "backend\app\services\nlp_service.py",
  "backend\app\services\incident_service.py",
  "backend\app\services\alert_dispatcher.py",
  "backend\app\services\audit_service.py",
  "backend\app\services\heatmap_service.py",
  "backend\app\services\s3_service.py",
  "backend\app\services\ml\__init__.py",
  "backend\app\services\ml\isolation_forest_service.py",
  "backend\app\services\ml\lstm_service.py",
  "backend\app\services\ml\train_isolation_forest.py",
  "backend\app\services\ml\train_lstm.py",
  "backend\app\services\connectors\__init__.py",
  "backend\app\services\connectors\vpn_connector.py",
  "backend\app\services\connectors\gitlab_connector.py",
  "backend\app\services\connectors\gdrive_connector.py",
  "backend\app\services\connectors\jira_connector.py",
  "backend\app\services\connectors\slack_connector.py",
  "backend\app\services\connectors\cert_dataset_loader.py",
  "backend\app\workers\__init__.py",
  "backend\app\workers\log_consumer.py",
  "backend\app\workers\pipeline_worker.py",
  "backend\app\workers\alert_escalation_worker.py",
  "backend\app\tests\__init__.py",
  "backend\app\tests\conftest.py",
  "backend\app\tests\test_ingestion.py",
  "backend\app\tests\test_baseline.py",
  "backend\app\tests\test_anomaly.py",
  "backend\app\tests\test_risk.py",
  "backend\app\tests\test_explain.py",
  "backend\app\tests\test_incidents.py",
  "backend\app\tests\test_alerts.py",
  "backend\app\tests\test_audit.py",
  "backend\alembic\env.py",
  "backend\alembic\script.py.mako",
  "backend\requirements.txt",
  "backend\Dockerfile",
  "backend\.env"
)
foreach ($f in $backendFiles) {
  $dir = Split-Path $f -Parent
  if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  New-Item -ItemType File -Force -Path $f | Out-Null
}

# Data and ML directories
New-Item -ItemType Directory -Force -Path "data\cert_dataset" | Out-Null
New-Item -ItemType File -Force -Path "data\synthetic_asset_simulator.py" | Out-Null
New-Item -ItemType Directory -Force -Path "ml\notebooks" | Out-Null
New-Item -ItemType Directory -Force -Path "ml\evaluation" | Out-Null
New-Item -ItemType File -Force -Path "ml\evaluation\M3_precision_recall_report.md" | Out-Null

# Electron agent
New-Item -ItemType Directory -Force -Path "electron-agent" | Out-Null
foreach ($f in @("main.js","watcher.js","uploader.js","preload.js","package.json")) {
  New-Item -ItemType File -Force -Path "electron-agent\$f" | Out-Null
}

# Infra and docs
New-Item -ItemType Directory -Force -Path "infra" | Out-Null
New-Item -ItemType Directory -Force -Path "docs" | Out-Null
New-Item -ItemType File -Force -Path "docs\BTI_API_Collection.postman.json" | Out-Null

# Root files
New-Item -ItemType File -Force -Path "docker-compose.yml" | Out-Null
New-Item -ItemType File -Force -Path ".env" | Out-Null
New-Item -ItemType File -Force -Path ".env.example" | Out-Null

Write-Host ""
Write-Host "✅ BTI folder structure created successfully!" -ForegroundColor Green
Write-Host "   Next: initialize frontend with Next.js (Part 4)" -ForegroundColor Cyan
```

---

## PART 4 — Initialize Next.js Frontend

Run this from inside `bti-platform/`:

```powershell
npx create-next-app@14 frontend `
  --typescript `
  --tailwind `
  --eslint `
  --app `
  --src-dir=false `
  --import-alias="@/*" `
  --no-git
```

When prompted:
- Would you like to use TypeScript? → **Yes**
- Would you like to use ESLint? → **Yes**
- Would you like to use Tailwind CSS? → **Yes**
- Would you like to use the `src/` directory? → **No**
- Would you like to use App Router? → **Yes**
- Would you like to customize the default import alias? → **No**

After it finishes, install additional frontend dependencies:

```powershell
cd frontend

npm install recharts lucide-react clsx date-fns

npm install -D @types/node

cd ..
```

Verify Next.js runs:
```powershell
cd frontend
npm run dev
```
Open http://localhost:3000 → should show the default Next.js page. Press `Ctrl+C` to stop.

---

## PART 5 — Set Up Python Backend (Local + Virtual Env)

You need a local Python environment for running the FastAPI server **outside Docker** during development (faster reload), and for running the Jupyter notebooks.

```powershell
# From bti-platform/backend/
cd backend

# Create virtual environment
python -m venv venv

# Activate it (Windows PowerShell)
.\venv\Scripts\Activate.ps1

# If you get an execution policy error, run first:
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser

# Now install all dependencies (this takes 5-10 minutes first time)
pip install -r requirements.txt

# Verify FastAPI is installed
python -c "import fastapi; print('FastAPI OK:', fastapi.__version__)"
python -c "import sqlalchemy; print('SQLAlchemy OK:', sqlalchemy.__version__)"
python -c "import alembic; print('Alembic OK:', alembic.__version__)"
```

> 💡 **Important:** Always activate the venv before working on the backend:
> ```powershell
> .\venv\Scripts\Activate.ps1
> ```
> You'll see `(venv)` at the start of your prompt when it's active.

---

### 5.1 — Install spaCy Language Model

```powershell
# Still inside backend/ with venv activated
python -m spacy download en_core_web_sm
```

---

### 5.2 — Separate ML Requirements (for Moueed's machine)

TensorFlow is large (~500MB). If the standard requirements.txt install fails, try installing ML packages separately:

```powershell
# Core packages first
pip install fastapi uvicorn sqlalchemy alembic psycopg2-binary pydantic pydantic-settings python-jose passlib aio-pika redis requests python-multipart

# ML packages (may take longer)
pip install scikit-learn numpy pandas matplotlib seaborn jupyter
pip install tensorflow==2.16.1
pip install shap
pip install spacy && python -m spacy download en_core_web_sm
```

---

## PART 6 — Initialize Alembic

```powershell
# Inside backend/ with venv activated
cd backend

# Initialize alembic
alembic init alembic
```

This creates:
```
backend/alembic/
├── env.py           ← You will replace this content (see Day 1 guide)
├── script.py.mako
├── README
└── versions/        ← Migrations go here
```

Also creates `backend/alembic.ini`. Open `alembic.ini` and find this line:
```
sqlalchemy.url = driver://user:pass@localhost/dbname
```
Change it to:
```
sqlalchemy.url = postgresql://bti_app:bti_secret_123@localhost:5432/bti
```
(or leave it — we override it in env.py using `config.settings.DATABASE_URL`)

---

## PART 7 — Fill in `.env` File (Root of project)

Copy `.env.example` content and fill in your `.env`:

```powershell
# From bti-platform/ root
Copy-Item .env.example .env
```

Then open `.env` in VS Code and fill in:

```env
# Database
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_DB=bti
POSTGRES_USER=bti_app
POSTGRES_PASSWORD=bti_secret_123

# RabbitMQ
RABBITMQ_URL=amqp://guest:guest@localhost:5672/

# Redis
REDIS_URL=redis://localhost:6379/0

# Auth
JWT_SECRET_KEY=bti_dev_secret_key_2026_change_in_prod

# M4 Risk Weights
RISK_WEIGHT_ALPHA=0.4
RISK_WEIGHT_BETA=0.3
RISK_WEIGHT_GAMMA=0.2
RISK_WEIGHT_DELTA=0.1

# M4.2 Sigmoid
SIGMOID_SCALE=10.0
SIGMOID_SHIFT=0.5

# M6 Alerting (fill in real values when implementing M6)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SLACK_WEBHOOK_URL=
ALERT_ESCALATION_MINUTES=10
AUTO_SUSPEND_MINUTES=30

# M9 Storage (fill in when implementing M9)
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_BUCKET_NAME=bti-secure-storage
AWS_REGION=eu-west-1
```

> ⚠️ **Never commit `.env` to GitHub.** It's in `.gitignore`. Each developer has their own `.env`.

---

## PART 8 — Add `docker-compose.yml` and `.env.example`

Add these two files now so the repo is runnable from day one.

### `docker-compose.yml` (root of project)

```yaml
version: "3.9"

services:
  postgres:
    image: timescale/timescaledb:latest-pg15
    container_name: bti_postgres
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-bti}
      POSTGRES_USER: ${POSTGRES_USER:-bti_app}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-bti_secret_123}
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U bti_app -d bti"]
      interval: 10s
      timeout: 5s
      retries: 5

  rabbitmq:
    image: rabbitmq:3-management
    container_name: bti_rabbitmq
    ports:
      - "5672:5672"
      - "15672:15672"
    environment:
      RABBITMQ_DEFAULT_USER: guest
      RABBITMQ_DEFAULT_PASS: guest

  redis:
    image: redis:7-alpine
    container_name: bti_redis
    ports:
      - "6379:6379"

  backend:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: bti_backend
    env_file:
      - .env
    ports:
      - "8000:8000"
    volumes:
      - ./backend:/app
    depends_on:
      postgres:
        condition: service_healthy
      rabbitmq:
        condition: service_started
      redis:
        condition: service_started
    command: uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

  worker:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: bti_worker
    env_file:
      - .env
    volumes:
      - ./backend:/app
    depends_on:
      - backend
    command: python -m app.workers.log_consumer

  scheduler:
    build:
      context: ./backend
      dockerfile: Dockerfile
    container_name: bti_scheduler
    env_file:
      - .env
    volumes:
      - ./backend:/app
    depends_on:
      - backend
    command: python -m app.workers.alert_escalation_worker

volumes:
  postgres_data:
```

### `backend/Dockerfile`

```dockerfile
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8000
```

---

## PART 9 — First Docker Run (Verify Everything Works)

```powershell
# From bti-platform/ root
# Start only the infrastructure services (not the app yet — app code isn't written)
docker-compose up postgres rabbitmq redis -d

# Check all 3 are running
docker ps
```

You should see 3 containers running:
```
bti_postgres   → port 5432
bti_rabbitmq   → ports 5672, 15672
bti_redis      → port 6379
```

Verify each:
```powershell
# Test PostgreSQL
docker exec -it bti_postgres psql -U bti_app -d bti -c "SELECT version();"

# Test RabbitMQ — open in browser
# http://localhost:15672  (login: guest / guest)

# Test Redis
docker exec -it bti_redis redis-cli ping
# Should return: PONG
```

---

## PART 10 — Download CERT Dataset (Moueed does this)

The CERT Insider Threat Dataset v4.2 is required for training M3.

**Download Source:**
- Official: https://kilthub.cmu.edu/articles/dataset/Insider_Threat_Test_Dataset/12841247
- Alternative request: https://resources.sei.cmu.edu/library/asset-view.cfm?assetid=508099

**Files you need from `r4.2/` folder:**
```
logon.csv    ← VPN/workstation login events
file.csv     ← File system access events
http.csv     ← Web browsing events
device.csv   ← USB/removable device events
email.csv    ← Email send/receive events
```

Place them in:
```
bti-platform/
└── data/
    └── cert_dataset/
        ├── logon.csv
        ├── file.csv
        ├── http.csv
        ├── device.csv
        └── email.csv
```

> 💡 **If download takes time:** The dataset requires a form submission. Submit it now so it's ready by Day 1. While waiting, you can still complete Parts 1-9.

---

## PART 11 — VS Code Workspace Setup

Create a workspace file so all three developers open the project the same way:

Create `bti-platform/bti.code-workspace`:

```json
{
  "folders": [
    { "name": "🚀 BTI Root",     "path": "." },
    { "name": "⚡ Backend",      "path": "./backend" },
    { "name": "🎨 Frontend",     "path": "./frontend" },
    { "name": "🤖 ML Notebooks", "path": "./ml" },
    { "name": "📦 Electron",     "path": "./electron-agent" }
  ],
  "settings": {
    "python.defaultInterpreterPath": "./backend/venv/Scripts/python.exe",
    "python.terminal.activateEnvironment": true,
    "editor.formatOnSave": true,
    "editor.defaultFormatter": "esbenp.prettier-vscode",
    "[python]": {
      "editor.defaultFormatter": "ms-python.python"
    },
    "files.exclude": {
      "**/__pycache__": true,
      "**/*.pyc": true,
      "**/node_modules": true,
      "**/.next": true
    }
  },
  "extensions": {
    "recommendations": [
      "ms-python.python",
      "ms-python.pylance",
      "ms-toolsai.jupyter",
      "dbaeumer.vscode-eslint",
      "esbenp.prettier-vscode",
      "bradlc.vscode-tailwindcss",
      "rangav.vscode-thunder-client",
      "eamodio.gitlens",
      "ms-azuretools.vscode-docker"
    ]
  }
}
```

Open VS Code with: `code bti.code-workspace`

---

## PART 12 — Verify Jupyter Notebooks Work (Moueed)

```powershell
# Inside backend/ with venv activated
cd backend
.\venv\Scripts\Activate.ps1

# Test Jupyter
jupyter notebook
```

A browser tab should open at `http://localhost:8888`. Navigate to `ml/notebooks/` and create a test notebook. Run:
```python
import pandas as pd
import numpy as np
import sklearn
import tensorflow as tf
print("pandas:", pd.__version__)
print("numpy:", np.__version__)
print("sklearn:", sklearn.__version__)
print("tensorflow:", tf.__version__)
```
All should print version numbers without errors. Press `Ctrl+C` to stop Jupyter.

Alternatively, use **VS Code's Jupyter support** — just open the `.ipynb` file in VS Code and select your venv as the kernel.

---

## PART 13 — Final Pre-Sprint Verification Checklist

Run through this checklist before Day 1. All items must be ✅.

### Everyone
- [ ] Git installed and configured (`git config --global user.name "Your Name"`)
- [ ] GitHub account created and repo cloned
- [ ] Feature branch created (`feature/yourname-modules`)
- [ ] Docker Desktop running — `docker run hello-world` passes
- [ ] `docker-compose up postgres rabbitmq redis -d` starts 3 containers
- [ ] RabbitMQ management UI accessible at http://localhost:15672
- [ ] Redis responding to `ping` with `PONG`

### Kashif
- [ ] Python 3.11 installed and in PATH
- [ ] `venv` created inside `backend/` and activated
- [ ] `pip install -r requirements.txt` completes without errors
- [ ] `alembic init alembic` ran successfully
- [ ] `.env` file filled in

### Moueed (You)
- [ ] Python 3.11 installed and in PATH
- [ ] `venv` created inside `backend/` and activated
- [ ] `tensorflow`, `scikit-learn`, `shap`, `pandas` all import successfully
- [ ] Jupyter notebook opens and all libraries load
- [ ] CERT v4.2 dataset requested/downloaded — CSVs in `data/cert_dataset/`
- [ ] VS Code Jupyter extension installed

### Hamza
- [ ] Python 3.11 installed and in PATH
- [ ] `venv` created inside `backend/` and activated
- [ ] `boto3` imports successfully (for M9)
- [ ] Node.js 20 installed (for Electron, M9)

### Frontend (Kashif + Moueed together)
- [ ] `npx create-next-app@14 frontend` completed successfully
- [ ] `cd frontend && npm run dev` starts at http://localhost:3000
- [ ] Tailwind CSS working (try adding a `className="bg-blue-500"` to a div)

---

## PART 14 — Communication Setup

Before Day 1, set up your team communication:

1. **Create a WhatsApp/Discord group** called "BTI Dev Team"
2. **Create a shared Google Drive folder** called "BTI Project" — share with all three
   - Upload CERT dataset here once downloaded so everyone can access it
3. **Set up a shared Notion or Google Doc** for daily standup notes
4. **Agree on daily standup time** — suggest 9:00 AM every day (15 min max)

---

## Pre-Sprint Done — You Are Ready for Day 1 When:

```
✅ bti-platform/ folder exists on everyone's machine
✅ GitHub repo created, cloned, feature branches created
✅ docker-compose up starts postgres + rabbitmq + redis
✅ Python venv active, all requirements installed
✅ Next.js frontend scaffolded and runs at localhost:3000
✅ CERT dataset in data/cert_dataset/ (or download in progress)
✅ VS Code workspace file opens the project correctly
✅ Team standup time agreed, communication group active
```

**Time estimate:** Pre-sprint setup takes approximately **2-3 hours per person** if done from scratch. Plan a half-day session together (or individually) to complete this before Day 1.
