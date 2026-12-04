# BTI Platform - AWS Cloud Deployment Log

## Quick Restart Routine (every time you stop/start the instance)

The instance gets a new public IP every time it's stopped and started (no Elastic IP attached - see note below). One-time setup is already done (persistent swap, `restart: unless-stopped` on every service, and an `update-ip.sh` helper script), so restarting is now just:

1. Start the instance in the AWS Console (EC2 -> Instances -> select it -> Instance state -> Start instance). Do not use "Launch instance" - that creates a new, empty server.
2. Copy the new "Public IPv4 address" shown in the console.
3. SSH in with it:
   ```powershell
   ssh -i "F:\oracle keys\amazon key\bti-key.pem" ubuntu@<new-ip>
   ```
4. Run the helper script:
   ```bash
   cd ~/bti-platform && ./update-ip.sh
   ```
   This detects the IP change, updates `.env`/`docker-compose.yml`, rebuilds the frontend (its API URL is baked in at build time), and brings every container up.
5. Wait ~3-5 minutes for the backend to finish loading the ML models, then visit `http://<new-ip>:3000`.

That's it - swap and all containers now auto-start/persist on their own, so no manual swap recreation or `docker compose up -d` is needed anymore.

## Deploying a Code Update (pull latest from the branch)

The server keeps its own modifications to `docker-compose.yml` (zenko image,
baked-in IP) and to the `xgb_*.pkl` artifacts, so never `git reset --hard` -
stash instead. RAM is only 908MB, so the frontend build needs the ML services
stopped first or it can OOM.

```bash
cd ~/bti-platform
cp backend/agent_bundle/bti-agent.exe ~/bti-agent.exe.bak   # LFS safety net
git stash push -m "server-specific" docker-compose.yml \
    backend/app/ml_artifacts/xgb_model.pkl backend/app/ml_artifacts/xgb_scaler.pkl
git fetch origin feature/moueed-m3-m4-m5
git merge --ff-only origin/feature/moueed-m3-m4-m5
git stash pop
file backend/agent_bundle/bti-agent.exe      # must be PE32, not an LFS pointer

docker compose stop backend worker scheduler pgadmin   # free RAM for the build
docker compose up -d --build frontend                  # frontend is baked at build time
docker compose up -d                                   # bring everything back
```

Give the backend 3-5 minutes to reload the ML models, then check
`curl -s -o /dev/null -w '%{http_code}' http://localhost:8000/health`.

### One-time setup already completed (for reference - do not re-run)

- Swap made persistent via `/etc/fstab` (`/swapfile none swap sw 0 0`).
- `restart: unless-stopped` added to `postgres`, `rabbitmq`, `redis`, and `backend` in `docker-compose.yml` (the other services already had it).
- `~/bti-platform/update-ip.sh` created on the server:
  ```bash
  #!/bin/bash
  set -e
  cd ~/bti-platform
  OLD_IP=$(grep -oP '(?<=http://)[0-9.]+(?=:3000)' .env | head -1)
  NEW_IP=$(curl -s http://169.254.169.254/latest/meta-data/public-ipv4)
  echo "Old IP: $OLD_IP  ->  New IP: $NEW_IP"
  if [ "$OLD_IP" != "$NEW_IP" ]; then
    sed -i "s/$OLD_IP/$NEW_IP/g" .env docker-compose.yml
    docker compose up -d --build frontend
  fi
  docker compose up -d
  echo "Done. http://$NEW_IP:3000 (give it 3-5 min to finish loading)"
  ```

### Why not an Elastic IP?

An Elastic IP is free only while attached to a *running* instance - if attached while the instance is stopped (which is the whole point of stopping it to save cost), AWS charges for the idle IP. Since the goal here is to stop the instance to save credit, a static IP would work against that, so the `update-ip.sh` approach above was used instead.

## Instance Details

| Field | Value |
|-------|-------|
| Provider | AWS EC2 |
| Region | ap-southeast-2 (Sydney) |
| Instance Type | t3.micro (Free Tier, 12 months) |
| OS | Ubuntu 26.04 LTS |
| Instance ID | i-03b357c97a09371a2 |
| Public IP | 52.65.64.147 (changes on every stop/start - no Elastic IP attached) |
| SSH Key | F:\oracle keys\amazon key\bti-key.pem |
| SSH Command | `ssh -i "F:\oracle keys\amazon key\bti-key.pem" ubuntu@52.65.64.147` |

## Access URLs

| Service | URL |
|---------|-----|
| Frontend | http://52.65.64.147:3000 |
| Backend API | http://52.65.64.147:8000/api/v1 |
| RabbitMQ UI | http://52.65.64.147:15672 |
| MinIO/Storage | http://52.65.64.147:9000 |

> **Note:** public IP was 3.107.225.209 at original launch, then 16.179.161.157, now 52.65.64.147 - AWS reassigns a new IP on every stop/start unless an Elastic IP is attached. After each restart, update `.env` and `docker-compose.yml` on the server and rebuild the frontend (see "Restart All Services After Reboot" below) - the API URL is baked in at build time.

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
| **8** | **`zenko/cloudserver`** | **SUCCESS - S3-compatible, free, public** |

**Final solution**: `zenko/cloudserver` - open-source S3-compatible server on Docker Hub.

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
Local database backup overwrote migrated schema - added missing columns manually:
```bash
docker exec bti_postgres psql -U bti_app -d bti -c "
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS hash VARCHAR(255);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS hash_ts TIMESTAMPTZ;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS before_value JSON;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS after_value JSON;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS category VARCHAR(50);
"
```

### 11. Agent EXE Delivery (now via Git LFS)

The `bti-agent.exe` (80MB) is tracked in Git LFS as of commit `cc0d023`, so a
normal `git pull` brings it down. **`git-lfs` must be installed on the server**
or the pull silently replaces the real binary with a 133-byte pointer file and
agent downloads break:

```bash
sudo apt-get install -y git-lfs && git lfs install
```

Always confirm after pulling:

```bash
file backend/agent_bundle/bti-agent.exe   # must say: PE32 executable
sha256sum backend/agent_bundle/bti-agent.exe
```

Historical method (no longer needed) — manual upload from the local PC:
```powershell
scp -i "F:\oracle keys\amazon key\bti-key.pem" "F:\fyp project sprint work\bti-platform\backend\agent_bundle\bti-agent.exe" ubuntu@<ip>:/home/ubuntu/bti-platform/backend/agent_bundle/
```

## docker-compose Changes on Server

| Change | Reason |
|--------|--------|
| `minio` image → `zenko/cloudserver` | MinIO unavailable on all free registries |
| `MINIO_ENDPOINT` → `http://minio:9000` | Match Zenko CloudServer port mapping |
| `MINIO_PUBLIC_ENDPOINT` → `http://3.107.225.209:9000` | External browser access |
| `VITE_API_URL` → `http://3.107.225.209:8000/api/v1` | Cloud server IP |
| Removed `minio/minio-docker/` build context | Replaced with Zenko |
| `VITE_SHOW_DEMO_LOGIN: "false"` added | Hide the demo quick-login buttons on the shared server; local builds keep the default `"true"`. Re-add this line after any `docker-compose.yml` reset, then rebuild the frontend. |

> **Note:** `VITE_SHOW_DEMO_LOGIN=false` only removes the buttons and the
> credentials from the JS bundle. The demo accounts themselves remain active and
> can still be signed into by anyone who knows the passwords listed above. To
> actually restrict access, change those passwords or deactivate the accounts.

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
| bti_worker | ./backend | - | Running |
| bti_scheduler | ./backend | - | Running |
| bti_frontend | ./frontend | 3000 | Running |

## Important Notes

- **Backend startup time**: ~3-5 minutes (loads XGBoost + LSTM + Isolation Forest + SHAP)
- **Swap is not persistent**: After reboot, re-run swap commands or add to `/etc/fstab`
- **bti-agent.exe**: Now tracked in Git LFS - `git-lfs` must be installed on the server, otherwise the pull leaves a pointer file instead of the binary
- **Free tier duration**: AWS t3.micro free for 12 months from account creation

## Make Swap Persistent After Reboot

```bash
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## Restart All Services After Reboot

```bash
cd ~/bti-platform && docker compose up -d
```

## Oracle Cloud Attempts (Failed - for reference)

Before switching to AWS, Oracle Cloud Free Tier (ARM Ampere A1) was attempted:
- Mumbai region (AD-1): "Out of host capacity"
- Singapore region (new account): "Out of host capacity" / "TenantCapacityExceeded"
- Root cause: Oracle ARM free tier has extremely limited availability - slots taken immediately

**Decision**: Switched to AWS Free Tier (t3.micro) - worked immediately.
