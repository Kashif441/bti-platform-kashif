# BTI Platform — AWS Cloud Deployment Log

## Instance Details

| Field | Value |
|-------|-------|
| Provider | AWS EC2 |
| Region | ap-southeast-2 (Sydney) |
| Instance Type | t3.micro (Free Tier, 12 months) |
| OS | Ubuntu 26.04 LTS |
| Instance ID | i-03b357c97a09371a2 |
| Public IP | 3.107.225.209 |
| SSH Key | F:\oracle keys\amazon key\bti-key.pem |
| SSH Command | `ssh -i "F:\oracle keys\amazon key\bti-key.pem" ubuntu@3.107.225.209` |

## Access URLs

| Service | URL |
|---------|-----|
| Frontend | http://3.107.225.209:3000 |
| Backend API | http://3.107.225.209:8000/api/v1 |
| RabbitMQ UI | http://3.107.225.209:15672 |
| MinIO/Storage | http://3.107.225.209:9000 |

## Demo Credentials

| Account | Email | Password |
|---------|-------|----------|
| Admin | admin@bti.local | Admin@1234 |
| IT Head | ithead@bti.local | Admin@1234 |
| Demo Users | alice.chen@bti.local etc. | Demo@1234 |

## Deployment Steps Performed

### 1. AWS EC2 Instance Launch
- Launched t3.micro in Sydney (ap-southeast-2) via EC2 GUI
- Selected Ubuntu 26.04 LTS AMI
- Created key pair `bti-key.pem`, saved to `F:\oracle keys\amazon key\`
- Security Group: opened ports 22 (SSH), 3000 (frontend), 8000 (backend)

### 2. SSH Key Permissions Fix (Windows)
Windows requires restricted permissions on .pem files:
```powershell
icacls "F:\oracle keys\amazon key\bti-key.pem" /inheritance:r
icacls "F:\oracle keys\amazon key\bti-key.pem" /remove "NT AUTHORITY\Authenticated Users"
icacls "F:\oracle keys\amazon key\bti-key.pem" /remove "BUILTIN\Users"
icacls "F:\oracle keys\amazon key\bti-key.pem" /grant:r "$($env:USERNAME):(R)"
```

### 3. Docker Installation
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker ubuntu
newgrp docker
```

### 4. Repository Clone
```bash
git clone -b feature/moueed-m3-m4-m5 https://abdul15x:TOKEN@github.com/abdul15x/bti-platform.git
cd bti-platform
```

### 5. Environment Configuration
```bash
cp .env.example .env
# Set in .env:
# BTI_SERVER_URL=http://3.107.225.209:8000/api/v1
# FRONTEND_URL=http://3.107.225.209:3000
# SMTP_HOST=smtp.gmail.com
# SMTP_PORT=587
# SMTP_USER=a67501402@gmail.com
# SMTP_PASSWORD=<app-password>
```

Updated frontend API URL in docker-compose.yml:
```bash
sed -i 's|VITE_API_URL:.*|VITE_API_URL: http://3.107.225.209:8000/api/v1|' docker-compose.yml
```

### 6. MinIO Image Issues (Documented for Reference)

Multiple approaches failed:

| Attempt | Image/Method | Result |
|---------|-------------|--------|
| 1 | `quay.io/minio/minio:latest` | 401 UNAUTHORIZED (requires org membership) |
| 2 | `minio/minio:latest` | Docker Hub repo does not exist |
| 3 | `bitnami/minio:latest` | Docker Hub repo does not exist |
| 4 | Build from `dl.min.io` binary | 410 Gone (URL discontinued) |
| 5 | Build from GitHub releases | 404 Not Found |
| 6 | `localstack/localstack` | Requires paid license (free tier removed) |
| 7 | Snap install MinIO | GLIBC compatibility error on Ubuntu 26.04 |
| **8** | **`zenko/cloudserver`** | **SUCCESS — S3-compatible, free, public** |

**Final solution**: `zenko/cloudserver` — open-source S3-compatible server on Docker Hub.

### 7. Swap Space Added
t3.micro has only 1GB RAM. ML models (XGBoost + LSTM + Isolation Forest) exceed this:
```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
```
Result: 2GB swap added, ML models load successfully (~3-5 minutes startup time).

### 8. Docker Hub Login Required
AWS IPs are rate-limited by Docker Hub. Solution:
```bash
docker login  # with Docker Hub account
```

### 9. Database Setup
```bash
# Run migrations
docker exec bti_backend alembic upgrade head

# Seed demo data
docker exec bti_backend python scripts/seed_demo_users.py

# Activate all users (seeded as pending_invite)
docker exec bti_postgres psql -U bti_app -d bti -c "UPDATE users SET account_status = 'active';"
```

### 10. Missing audit_log Columns Fix
Local database backup overwrote migrated schema — added missing columns manually:
```bash
docker exec bti_postgres psql -U bti_app -d bti -c "
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS hash VARCHAR(255);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS hash_ts TIMESTAMPTZ;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS before_value JSON;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS after_value JSON;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS category VARCHAR(50);
"
```

### 11. Agent EXE Upload
The `bti-agent.exe` (80MB) was not in Git. Upload from local PC:
```powershell
scp -i "F:\oracle keys\amazon key\bti-key.pem" "F:\fyp project sprint work\bti-platform\backend\agent_bundle\bti-agent.exe" ubuntu@3.107.225.209:/home/ubuntu/bti-platform/backend/agent_bundle/
```

## docker-compose Changes on Server

| Change | Reason |
|--------|--------|
| `minio` image → `zenko/cloudserver` | MinIO unavailable on all free registries |
| `MINIO_ENDPOINT` → `http://minio:9000` | Match Zenko CloudServer port mapping |
| `MINIO_PUBLIC_ENDPOINT` → `http://3.107.225.209:9000` | External browser access |
| `VITE_API_URL` → `http://3.107.225.209:8000/api/v1` | Cloud server IP |
| Removed `minio/minio-docker/` build context | Replaced with Zenko |

## .env Changes on Server

```
BTI_SERVER_URL=http://3.107.225.209:8000/api/v1
FRONTEND_URL=http://3.107.225.209:3000
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=a67501402@gmail.com
SMTP_PASSWORD=<gmail-app-password>
```

## Running Containers

| Container | Image | Port | Status |
|-----------|-------|------|--------|
| bti_postgres | timescale/timescaledb:latest-pg15 | 5433 | Running |
| bti_rabbitmq | rabbitmq:3-management | 5672, 15672 | Running |
| bti_redis | redis:7-alpine | 6379 | Running |
| bti_pgadmin | dpage/pgadmin4:latest | 5050 | Running |
| bti_minio | zenko/cloudserver | 9000 | Running |
| bti_backend | ./backend | 8000 | Running |
| bti_worker | ./backend | — | Running |
| bti_scheduler | ./backend | — | Running |
| bti_frontend | ./frontend | 3000 | Running |

## Important Notes

- **Backend startup time**: ~3-5 minutes (loads XGBoost + LSTM + Isolation Forest + SHAP)
- **Swap is not persistent**: After reboot, re-run swap commands or add to `/etc/fstab`
- **bti-agent.exe**: Not in Git, must be manually uploaded via SCP after fresh clone
- **Free tier duration**: AWS t3.micro free for 12 months from account creation

## Make Swap Persistent After Reboot

```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Restart All Services After Reboot

```bash
cd ~/bti-platform && docker compose up -d
```

## Oracle Cloud Attempts (Failed — for reference)

Before switching to AWS, Oracle Cloud Free Tier (ARM Ampere A1) was attempted:
- Mumbai region (AD-1): "Out of host capacity"
- Singapore region (new account): "Out of host capacity" / "TenantCapacityExceeded"
- Root cause: Oracle ARM free tier has extremely limited availability — slots taken immediately

**Decision**: Switched to AWS Free Tier (t3.micro) — worked immediately.
