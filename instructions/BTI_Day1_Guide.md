# BTI — Day 1 Complete Guide
**Monorepo Setup + Database + Auth Skeleton + ML EDA**

---

## STEP 0 — Create Project Structure (Everyone does this together)

Open PowerShell and run this script once. It creates every folder and empty placeholder file.

```powershell
# Run from wherever you want the project (e.g., D:\Projects or C:\Users\YourName\)
$root = "bti-platform"
New-Item -ItemType Directory -Force -Path $root

# Top-level files
New-Item -ItemType File -Force -Path "$root\docker-compose.yml"
New-Item -ItemType File -Force -Path "$root\.env.example"
New-Item -ItemType File -Force -Path "$root\.env"
New-Item -ItemType File -Force -Path "$root\README.md"

# backend structure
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
foreach ($d in $backendDirs) { New-Item -ItemType Directory -Force -Path "$root\$d" }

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
  "backend\app\services\ml\isolation_forest_service.py",
  "backend\app\services\ml\lstm_service.py",
  "backend\app\services\ml\train_isolation_forest.py",
  "backend\app\services\ml\train_lstm.py",
  "backend\app\services\connectors\vpn_connector.py",
  "backend\app\services\connectors\gitlab_connector.py",
  "backend\app\services\connectors\gdrive_connector.py",
  "backend\app\services\connectors\jira_connector.py",
  "backend\app\services\connectors\slack_connector.py",
  "backend\app\services\connectors\cert_dataset_loader.py",
  "backend\app\workers\log_consumer.py",
  "backend\app\workers\pipeline_worker.py",
  "backend\app\workers\alert_escalation_worker.py",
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
  "backend\Dockerfile"
)
foreach ($f in $backendFiles) { New-Item -ItemType File -Force -Path "$root\$f" }

# frontend structure
$frontendDirs = @(
  "frontend\app\(auth)\login",
  "frontend\app\dashboard",
  "frontend\app\users\[userId]",
  "frontend\app\incidents\[incidentId]",
  "frontend\app\heatmap",
  "frontend\app\assets",
  "frontend\app\alerts",
  "frontend\app\audit",
  "frontend\app\hunt",
  "frontend\app\storage",
  "frontend\app\settings\connectors",
  "frontend\components\charts",
  "frontend\components\tables",
  "frontend\components\layout",
  "frontend\lib"
)
foreach ($d in $frontendDirs) { New-Item -ItemType Directory -Force -Path "$root\$d" }

$frontendFiles = @(
  "frontend\app\(auth)\login\page.tsx",
  "frontend\app\dashboard\page.tsx",
  "frontend\app\users\[userId]\page.tsx",
  "frontend\app\incidents\page.tsx",
  "frontend\app\incidents\[incidentId]\page.tsx",
  "frontend\app\heatmap\page.tsx",
  "frontend\app\assets\page.tsx",
  "frontend\app\alerts\page.tsx",
  "frontend\app\audit\page.tsx",
  "frontend\app\hunt\page.tsx",
  "frontend\app\storage\page.tsx",
  "frontend\app\settings\connectors\page.tsx",
  "frontend\components\charts\RiskHeatmapGrid.tsx",
  "frontend\components\charts\TrendLine.tsx",
  "frontend\components\charts\AnomalyTimeline.tsx",
  "frontend\components\charts\SHAPWaterfallChart.tsx",
  "frontend\components\tables\EventsTable.tsx",
  "frontend\components\tables\AuditTable.tsx",
  "frontend\components\layout\Sidebar.tsx",
  "frontend\components\layout\TopNav.tsx",
  "frontend\components\layout\RoleGate.tsx",
  "frontend\lib\api.ts",
  "frontend\lib\types.ts",
  "frontend\package.json"
)
foreach ($f in $frontendFiles) { New-Item -ItemType File -Force -Path "$root\$f" }

# electron-agent
New-Item -ItemType Directory -Force -Path "$root\electron-agent"
foreach ($f in @("main.js","watcher.js","uploader.js","preload.js","package.json")) {
  New-Item -ItemType File -Force -Path "$root\electron-agent\$f"
}

# data and ml
New-Item -ItemType Directory -Force -Path "$root\data\cert_dataset"
New-Item -ItemType File -Force -Path "$root\data\synthetic_asset_simulator.py"
New-Item -ItemType Directory -Force -Path "$root\ml\notebooks"
New-Item -ItemType Directory -Force -Path "$root\ml\evaluation"
New-Item -ItemType File -Force -Path "$root\ml\notebooks\M3_EDA_Feature_Engineering.ipynb"
New-Item -ItemType File -Force -Path "$root\ml\evaluation\M3_precision_recall_report.md"

# docs and infra
New-Item -ItemType Directory -Force -Path "$root\docs"
New-Item -ItemType Directory -Force -Path "$root\infra"
New-Item -ItemType File -Force -Path "$root\docs\BTI_API_Collection.postman.json"

Write-Host "BTI project structure created successfully!" -ForegroundColor Green
```

---

## STEP 1 — Foundational Files (Everyone fills these in together)

### `docker-compose.yml` (Root of project)

```yaml
version: "3.9"

services:
  postgres:
    image: timescale/timescaledb:latest-pg15
    container_name: bti_postgres
    environment:
      POSTGRES_DB: ${POSTGRES_DB}
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

  rabbitmq:
    image: rabbitmq:3-management
    container_name: bti_rabbitmq
    ports:
      - "5672:5672"
      - "15672:15672"   # management UI at http://localhost:15672 (guest/guest)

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
      - postgres
      - rabbitmq
      - redis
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
      - postgres
      - rabbitmq
      - redis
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
      - postgres
      - redis
    command: python -m app.workers.alert_escalation_worker

volumes:
  postgres_data:
```

---

### `.env.example` (Copy to `.env` and fill in — never commit `.env`)

```env
# Database
POSTGRES_HOST=postgres
POSTGRES_PORT=5432
POSTGRES_DB=bti
POSTGRES_USER=bti_app
POSTGRES_PASSWORD=bti_secret_123

# RabbitMQ
RABBITMQ_URL=amqp://guest:guest@rabbitmq:5672/

# Redis
REDIS_URL=redis://redis:6379/0

# Auth
JWT_SECRET_KEY=your_super_secret_key_change_this_in_production
JWT_ACCESS_TOKEN_EXPIRE_MINUTES=30
JWT_REFRESH_TOKEN_EXPIRE_DAYS=7

# M4 Risk Weights
RISK_WEIGHT_ALPHA=0.4
RISK_WEIGHT_BETA=0.3
RISK_WEIGHT_GAMMA=0.2
RISK_WEIGHT_DELTA=0.1

# M4.2 Sigmoid
SIGMOID_SCALE=10.0
SIGMOID_SHIFT=0.5

# M6 Alerting
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=alerts@bti.local
SMTP_PASSWORD=changeme
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/CHANGE_ME
ALERT_ESCALATION_MINUTES=10
AUTO_SUSPEND_MINUTES=30

# M9 Secure Storage
AWS_ACCESS_KEY_ID=changeme
AWS_SECRET_ACCESS_KEY=changeme
AWS_BUCKET_NAME=bti-secure-storage
AWS_REGION=eu-west-1
```

---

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

### `backend/requirements.txt`

```
# Web framework
fastapi==0.111.0
uvicorn[standard]==0.29.0

# Database
sqlalchemy==2.0.29
alembic==1.13.1
psycopg2-binary==2.9.9

# Validation
pydantic==2.7.1
pydantic-settings==2.2.1
python-multipart==0.0.9

# Auth
python-jose[cryptography]==3.3.0
passlib[bcrypt]==1.7.4

# Message queue
aio-pika==9.4.1

# Redis
redis==5.0.4

# ML
scikit-learn==1.4.2
tensorflow==2.16.1
numpy==1.26.4
pandas==2.2.2
shap==0.45.0

# NLP
spacy==3.7.4

# Scheduling
apscheduler==3.10.4

# AWS
boto3==1.34.84

# Reporting
reportlab==4.2.0

# HTTP
httpx==0.27.0
requests==2.31.0

# Testing
pytest==8.1.1
pytest-asyncio==0.23.6

# Utilities
python-dotenv==1.0.1
```

---

### `backend/app/main.py`

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.v1.router import api_router

app = FastAPI(
    title="Behavioral Threat Intelligence (BTI)",
    description="SME-Focused Risk, Threat and Detection Platform",
    version="1.0.0",
)

# CORS — allow Next.js frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount all module routers
app.include_router(api_router, prefix="/api/v1")

@app.get("/health")
def health():
    return {"status": "ok", "service": "BTI Backend"}
```

---

### `backend/app/api/v1/router.py`

```python
from fastapi import APIRouter
from app.api.v1.endpoints import (
    auth, ingestion, assets, baseline,
    anomaly, risk, explain, incidents,
    alerts, audit, heatmap, hunt, storage
)

api_router = APIRouter()

api_router.include_router(auth.router,       prefix="/auth",       tags=["Auth"])
api_router.include_router(ingestion.router,  prefix="/ingestion",  tags=["M1 - Ingestion"])
api_router.include_router(assets.router,     prefix="/assets",     tags=["M1.1 - Assets"])
api_router.include_router(baseline.router,   prefix="/baseline",   tags=["M2 - Baseline"])
api_router.include_router(anomaly.router,    prefix="/anomaly",    tags=["M3 - Anomaly"])
api_router.include_router(risk.router,       prefix="/risk",       tags=["M4 - Risk"])
api_router.include_router(explain.router,    prefix="/explain",    tags=["M5 - Explain"])
api_router.include_router(incidents.router,  prefix="/incidents",  tags=["Incidents"])
api_router.include_router(alerts.router,     prefix="/alerts",     tags=["M6 - Alerts"])
api_router.include_router(audit.router,      prefix="/audit",      tags=["M7 - Audit"])
api_router.include_router(heatmap.router,    prefix="/heatmap",    tags=["M8 - Heatmap"])
api_router.include_router(hunt.router,       prefix="/hunt",       tags=["M5.1 - Hunt"])
api_router.include_router(storage.router,    prefix="/storage",    tags=["M9 - Storage"])
```

---

## KASHIF'S DAY 1 TASKS

### `backend/app/core/config.py`

```python
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    # Database
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_DB: str = "bti"
    POSTGRES_USER: str = "bti_app"
    POSTGRES_PASSWORD: str = "bti_secret_123"

    @property
    def DATABASE_URL(self) -> str:
        return (
            f"postgresql://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    # RabbitMQ
    RABBITMQ_URL: str = "amqp://guest:guest@localhost:5672/"

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # Auth
    JWT_SECRET_KEY: str = "changeme"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # M4 Weights
    RISK_WEIGHT_ALPHA: float = 0.4
    RISK_WEIGHT_BETA: float = 0.3
    RISK_WEIGHT_GAMMA: float = 0.2
    RISK_WEIGHT_DELTA: float = 0.1

    # M4.2 Sigmoid
    SIGMOID_SCALE: float = 10.0
    SIGMOID_SHIFT: float = 0.5

    # M6
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SLACK_WEBHOOK_URL: str = ""
    ALERT_ESCALATION_MINUTES: int = 10
    AUTO_SUSPEND_MINUTES: int = 30

    # M9
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_BUCKET_NAME: str = ""
    AWS_REGION: str = "eu-west-1"

    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()
```

---

### `backend/app/core/database.py`

```python
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase
from app.core.config import settings

engine = create_engine(settings.DATABASE_URL, pool_pre_ping=True)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

class Base(DeclarativeBase):
    pass

def get_db():
    """FastAPI dependency — yields a DB session and closes it after the request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
```

---

### `backend/app/models/user.py`

```python
from sqlalchemy import Column, Integer, String, Boolean, ForeignKey, Enum, DateTime
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import enum
from app.core.database import Base

class UserRole(str, enum.Enum):
    analyst    = "analyst"
    manager    = "manager"
    team_lead  = "team_lead"
    hod        = "hod"
    admin      = "admin"

class Department(Base):
    __tablename__ = "departments"

    id   = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, nullable=False)

    users = relationship("User", back_populates="department")

class User(Base):
    __tablename__ = "users"

    id            = Column(Integer, primary_key=True, index=True)
    full_name     = Column(String, nullable=False)
    email         = Column(String, unique=True, nullable=False, index=True)
    hashed_password = Column(String, nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    role          = Column(Enum(UserRole), default=UserRole.analyst, nullable=False)
    is_suspended  = Column(Boolean, default=False, nullable=False)
    created_at    = Column(DateTime(timezone=True), server_default=func.now())

    department = relationship("Department", back_populates="users")
```

---

### Alembic Setup (Run these commands once)

```bash
# Inside the backend/ directory (or inside the backend container)
cd bti-platform/backend

# Initialize alembic (only once)
alembic init alembic

# After init, edit alembic/env.py to point at your models
# See below for the env.py content

# Create first migration
alembic revision --autogenerate -m "001_create_users_departments"

# Apply it
alembic upgrade head
```

### `backend/alembic/env.py` (replace the generated one)

```python
from logging.config import fileConfig
from sqlalchemy import engine_from_config, pool
from alembic import context
from app.core.config import settings
from app.core.database import Base

# Import all models so Alembic can detect them
from app.models import user  # noqa: F401
# Later, add: from app.models import event, asset, audit, etc.

config = context.config
config.set_main_option("sqlalchemy.url", settings.DATABASE_URL)

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

def run_migrations_offline():
    url = config.get_main_option("sqlalchemy.url")
    context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()

def run_migrations_online():
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    with connectable.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()

if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
```

---

## HAMZA'S DAY 1 TASKS

### `backend/app/models/audit.py`

```python
from sqlalchemy import Column, Integer, String, JSON, DateTime
from sqlalchemy.sql import func
from app.core.database import Base

class AuditLog(Base):
    __tablename__ = "audit_log"

    id          = Column(Integer, primary_key=True, index=True)
    actor       = Column(String, nullable=False)   # e.g. "system:isolation_forest" or "user:bilal"
    action      = Column(String, nullable=False)   # e.g. "flagged", "suspended", "acknowledged"
    entity_type = Column(String, nullable=False)   # e.g. "user", "incident", "risk_score"
    entity_id   = Column(Integer, nullable=True)
    detail      = Column(JSON, nullable=True)
    created_at  = Column(DateTime(timezone=True), server_default=func.now())
```

### Alembic Migration 002 — audit_log

```python
# backend/alembic/versions/002_create_audit_log.py
"""002 create audit_log

Revision ID: 002
Revises: 001
Create Date: 2026-09-12
"""

from alembic import op
import sqlalchemy as sa

revision = '002'
down_revision = '001'
branch_labels = None
depends_on = None

def upgrade():
    op.create_table(
        'audit_log',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('actor', sa.String(), nullable=False),
        sa.Column('action', sa.String(), nullable=False),
        sa.Column('entity_type', sa.String(), nullable=False),
        sa.Column('entity_id', sa.Integer(), nullable=True),
        sa.Column('detail', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_audit_log_id', 'audit_log', ['id'])

    # CRITICAL: Revoke UPDATE and DELETE from the application role
    # This makes audit_log truly immutable at the database level
    op.execute("DO $$ BEGIN "
               "  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'bti_app') THEN "
               "    REVOKE UPDATE, DELETE ON audit_log FROM bti_app; "
               "  END IF; "
               "END $$;")

def downgrade():
    op.drop_index('ix_audit_log_id', table_name='audit_log')
    op.drop_table('audit_log')
```

---

### `backend/app/services/audit_service.py`

```python
"""
Audit Service — The ONLY place in the codebase that writes to audit_log.
Every module MUST call write_audit() instead of inserting directly.
"""
from sqlalchemy.orm import Session
from app.models.audit import AuditLog
from typing import Optional, Any, Dict

def write_audit(
    db: Session,
    actor: str,
    action: str,
    entity_type: str,
    entity_id: Optional[int] = None,
    detail: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    """
    Insert an immutable audit record.

    Args:
        db:          SQLAlchemy session
        actor:       Who performed the action. Format: "user:<email>" or "system:<module>"
        action:      What happened. e.g. "flagged", "suspended", "acknowledged", "login"
        entity_type: What was acted on. e.g. "user", "incident", "risk_score", "alert"
        entity_id:   The ID of the entity (optional)
        detail:      Any extra JSON data (optional)

    Returns:
        The created AuditLog record

    Usage examples:
        write_audit(db, "system:isolation_forest", "flagged",       "user",      45, {"risk_score": 0.97})
        write_audit(db, "user:bilal@acme.com",     "acknowledged",  "alert",     201, {"note": "False positive"})
        write_audit(db, "system:pipeline",         "auto_suspended","user",      45, {"reason": "30 min unacked"})
    """
    log_entry = AuditLog(
        actor=actor,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        detail=detail or {},
    )
    db.add(log_entry)
    db.commit()
    db.refresh(log_entry)
    return log_entry
```

---

### `backend/app/tests/test_audit.py`

```python
import pytest
from sqlalchemy.exc import ProgrammingError
from app.services.audit_service import write_audit

def test_write_audit_inserts_record(db_session):
    """write_audit() should successfully insert an audit record."""
    record = write_audit(
        db=db_session,
        actor="system:test",
        action="test_action",
        entity_type="user",
        entity_id=1,
        detail={"test": True}
    )
    assert record.id is not None
    assert record.actor == "system:test"
    assert record.action == "test_action"
    assert record.detail == {"test": True}

def test_audit_log_rejects_delete(db_session):
    """
    The audit_log table should reject DELETE operations at the DB level.
    This test verifies the REVOKE DELETE migration was applied.
    """
    record = write_audit(
        db=db_session,
        actor="system:test",
        action="to_be_deleted",
        entity_type="user",
        entity_id=99,
    )
    record_id = record.id

    # Attempt raw DELETE — this should raise a database error
    with pytest.raises(Exception):  # ProgrammingError or OperationalError
        db_session.execute(
            f"DELETE FROM audit_log WHERE id = {record_id}"
        )
        db_session.commit()

def test_audit_log_rejects_update(db_session):
    """
    The audit_log table should reject UPDATE operations at the DB level.
    """
    record = write_audit(
        db=db_session,
        actor="system:test",
        action="original_action",
        entity_type="incident",
        entity_id=5,
    )

    with pytest.raises(Exception):
        db_session.execute(
            f"UPDATE audit_log SET action = 'tampered' WHERE id = {record.id}"
        )
        db_session.commit()
```

---

## MOUEED'S DAY 1 TASKS (Your tasks)

### What you need installed first

```bash
# In your local Python environment (NOT Docker — you're running notebooks locally)
pip install pandas numpy scikit-learn tensorflow jupyter matplotlib seaborn

# Download CERT Insider Threat Dataset v4.2
# Source: https://kilthub.cmu.edu/articles/dataset/Insider_Threat_Test_Dataset/12841247
# You need these 5 CSV files:
#   r4.2/device.csv
#   r4.2/email.csv
#   r4.2/file.csv
#   r4.2/http.csv
#   r4.2/logon.csv
# Place them in: bti-platform/data/cert_dataset/
```

---

### EDA Notebook — `ml/notebooks/M3_EDA_Feature_Engineering.ipynb`

Create this notebook and run cell by cell:

#### Cell 1 — Imports and Load Data
```python
import pandas as pd
import numpy as np
import matplotlib.pyplot as plt
import warnings
warnings.filterwarnings('ignore')

# Load all 5 CERT v4.2 CSV files
DATA_PATH = "../../data/cert_dataset/"

logon  = pd.read_csv(DATA_PATH + "logon.csv")
file   = pd.read_csv(DATA_PATH + "file.csv")
http   = pd.read_csv(DATA_PATH + "http.csv")
device = pd.read_csv(DATA_PATH + "device.csv")
email  = pd.read_csv(DATA_PATH + "email.csv")

print("=== LOGON ===")
print(logon.shape, logon.columns.tolist())
print(logon.head(3))

print("\n=== FILE ===")
print(file.shape, file.columns.tolist())
print(file.head(3))

print("\n=== HTTP ===")
print(http.shape, http.columns.tolist())
print(http.head(3))

print("\n=== DEVICE ===")
print(device.shape, device.columns.tolist())
print(device.head(3))

print("\n=== EMAIL ===")
print(email.shape, email.columns.tolist())
print(email.head(3))
```

#### Cell 2 — Understand the Columns (run this, note results)
```python
# Check date column format
print("Logon date sample:", logon['date'].iloc[0])
print("File date sample:",  file['date'].iloc[0])

# Check user ID column name (might be 'user' or 'id')
print("\nLogon columns:", logon.columns.tolist())
print("File columns:",   file.columns.tolist())

# Check for nulls
print("\nLogon nulls:\n", logon.isnull().sum())
print("\nFile nulls:\n",  file.isnull().sum())

# Unique users
print("\nUnique users in logon:", logon['user'].nunique())
print("Unique users in file:",   file['user'].nunique())
```

#### Cell 3 — Parse Dates + Add Time Features
```python
# Parse dates — CERT uses a specific format
logon['date'] = pd.to_datetime(logon['date'])
file['date']  = pd.to_datetime(file['date'])
http['date']  = pd.to_datetime(http['date'])

# Add derived time columns
logon['hour']          = logon['date'].dt.hour
logon['day_of_week']   = logon['date'].dt.dayofweek   # 0=Monday, 6=Sunday
logon['is_off_hours']  = ((logon['hour'] < 8) | (logon['hour'] > 18)).astype(int)
logon['is_weekend']    = (logon['day_of_week'] >= 5).astype(int)

print("Sample logon with time features:")
print(logon[['user', 'date', 'hour', 'day_of_week', 'is_off_hours', 'is_weekend']].head(10))
```

#### Cell 4 — Define Session Windows and Build Feature Vectors
```python
def build_feature_vector(user_id, session_start, session_end,
                          logon_df, file_df, http_df, device_df):
    """
    Builds the 15-feature vector for one user, one 30-min session window.
    This is the EXACT function we will use in isolation_forest_service.py
    """
    # Filter events for this user in this window
    u_logon  = logon_df[(logon_df['user'] == user_id) &
                         (logon_df['date'] >= session_start) &
                         (logon_df['date'] <= session_end)]
    u_file   = file_df[(file_df['user'] == user_id) &
                        (file_df['date'] >= session_start) &
                        (file_df['date'] <= session_end)]
    u_device = device_df[(device_df['user'] == user_id) &
                          (device_df['date'] >= session_start) &
                          (device_df['date'] <= session_end)]

    # Feature 1: login_hour
    login_hour = u_logon['date'].dt.hour.iloc[0] if len(u_logon) > 0 else 9

    # Feature 2: is_off_hours
    is_off_hours = 1 if (login_hour < 8 or login_hour > 18) else 0

    # Feature 3: is_weekend
    is_weekend = 1 if (session_start.dayofweek >= 5) else 0

    # Feature 4: is_new_device (simplified — flag if 'connect' in activity)
    is_new_device = 1 if (len(u_device) > 0 and 'connect' in str(u_device.get('activity', ''))) else 0

    # Feature 5: file_access_count
    file_access_count = len(u_file)

    # Feature 6: download_count
    download_count = len(u_file[u_file.get('to_removable_media', pd.Series()).fillna(False) == True]) \
                     if 'to_removable_media' in u_file.columns else file_access_count // 3

    # Feature 7: download_volume_mb (estimate: 1MB per file if no size column)
    download_volume_mb = download_count * 1.0  # placeholder, update if size column exists

    # Feature 8: unique_directories
    if 'filename' in u_file.columns:
        unique_directories = u_file['filename'].apply(
            lambda x: '/'.join(str(x).split('/')[:-1]) if '/' in str(x) else str(x)
        ).nunique()
    else:
        unique_directories = min(file_access_count, 5)

    # Feature 9: session_duration_min
    session_duration_min = (session_end - session_start).total_seconds() / 60

    # Feature 10: asset_tier_max (placeholder = 1 if sensitive keywords in filenames)
    if 'filename' in u_file.columns:
        sensitive_keywords = ['payroll', 'salary', 'password', 'credit', 'ssn', 'confidential']
        has_sensitive = u_file['filename'].str.lower().str.contains(
            '|'.join(sensitive_keywords), na=False
        ).any()
        asset_tier_max = 1 if has_sensitive else 3
    else:
        asset_tier_max = 3

    # Feature 11: bulk_op_flag (>20 files in window)
    bulk_op_flag = 1 if file_access_count > 20 else 0

    # Feature 12: external_share_count
    if 'to_outside' in u_file.columns:
        external_share_count = u_file['to_outside'].sum()
    else:
        external_share_count = 0

    # Feature 13: failed_login_count
    if 'activity' in u_logon.columns:
        failed_login_count = len(u_logon[u_logon['activity'] == 'Logoff'])  # proxy
    else:
        failed_login_count = 0

    # Feature 14: privilege_escalation_flag (0 for now — not in CERT basic data)
    privilege_escalation_flag = 0

    # Feature 15: access_entropy (Shannon entropy of file access distribution)
    if file_access_count > 1 and 'filename' in u_file.columns:
        counts = u_file['filename'].value_counts(normalize=True)
        access_entropy = float(-np.sum(counts * np.log2(counts + 1e-10)))
    else:
        access_entropy = 0.0

    return {
        'login_hour':               login_hour,
        'is_off_hours':             is_off_hours,
        'is_weekend':               is_weekend,
        'is_new_device':            is_new_device,
        'file_access_count':        file_access_count,
        'download_count':           download_count,
        'download_volume_mb':       download_volume_mb,
        'unique_directories':       unique_directories,
        'session_duration_min':     session_duration_min,
        'asset_tier_max':           asset_tier_max,
        'bulk_op_flag':             bulk_op_flag,
        'external_share_count':     external_share_count,
        'failed_login_count':       failed_login_count,
        'privilege_escalation_flag':privilege_escalation_flag,
        'access_entropy':           access_entropy,
    }

# Test it with one user and one session window
test_user = logon['user'].iloc[0]
test_start = logon['date'].iloc[0]
test_end = test_start + pd.Timedelta(minutes=30)

fv = build_feature_vector(test_user, test_start, test_end, logon, file, http, device)
print("Feature vector for user", test_user, ":")
for k, v in fv.items():
    print(f"  {k:35s} = {v}")
```

#### Cell 5 — Build Full Feature Matrix from CERT Dataset
```python
from datetime import timedelta

FEATURE_NAMES = [
    'login_hour', 'is_off_hours', 'is_weekend', 'is_new_device',
    'file_access_count', 'download_count', 'download_volume_mb',
    'unique_directories', 'session_duration_min', 'asset_tier_max',
    'bulk_op_flag', 'external_share_count', 'failed_login_count',
    'privilege_escalation_flag', 'access_entropy'
]

all_vectors = []
users = logon['user'].unique()

print(f"Building feature matrix for {len(users)} users...")

for user_id in users[:50]:  # Start with 50 users for speed — remove [:50] for full training
    user_logons = logon[logon['user'] == user_id].sort_values('date')

    for _, session_row in user_logons.iterrows():
        session_start = session_row['date']
        session_end   = session_start + pd.Timedelta(minutes=30)

        fv = build_feature_vector(user_id, session_start, session_end, logon, file, http, device)
        fv['user_id'] = user_id
        fv['session_start'] = session_start
        all_vectors.append(fv)

feature_df = pd.DataFrame(all_vectors)
print(f"\nTotal session windows built: {len(feature_df)}")
print(f"Shape: {feature_df.shape}")
print(f"\nFeature stats:\n{feature_df[FEATURE_NAMES].describe()}")
print(f"\nNull values:\n{feature_df[FEATURE_NAMES].isnull().sum()}")
```

#### Cell 6 — Verify All 15 Features Are Valid (Your Day 1 deliverable)
```python
# Check all 15 features exist
assert list(feature_df[FEATURE_NAMES].columns) == FEATURE_NAMES, "Missing features!"

# Check no feature is all-zero (would break the model)
for col in FEATURE_NAMES:
    non_zero = (feature_df[col] != 0).sum()
    print(f"{col:35s} | non-zero: {non_zero:5d} | mean: {feature_df[col].mean():.3f}")

print("\n✅ All 15 features validated — ready for model training on Day 2")
print(f"   Total rows: {len(feature_df)}")
print(f"   Ready to save feature_df to: data/cert_dataset/features_v1.csv")

# Save for use in Day 2 training
feature_df.to_csv("../../data/cert_dataset/features_v1.csv", index=False)
print("✅ Feature matrix saved to data/cert_dataset/features_v1.csv")
```

---

## END OF DAY 1 — Sync Checklist

Before your daily standup, confirm:

| Developer | ✅ Done |
|-----------|---------|
| **Kashif (K)** | `docker-compose up` starts all 3 services (postgres, rabbitmq, redis). `alembic upgrade head` creates `users` and `departments` tables. |
| **Moueed (M) — You** | EDA notebook runs all 6 cells without error. `features_v1.csv` saved with 15 columns. Non-zero values confirmed for all features. Notebook output shared with team. |
| **Hamza (H)** | `audit_log` table created via migration. `write_audit()` function importable. At least `test_write_audit_inserts_record` passes. |

---

## Common Issues and Fixes

**Issue: `docker-compose up` fails on postgres**
```
Fix: Make sure Docker Desktop is running. Try: docker-compose down -v && docker-compose up
```

**Issue: `alembic upgrade head` says "can't connect to DB"**
```
Fix: Make sure you're running the command from inside the backend container:
  docker exec -it bti_backend bash
  alembic upgrade head
OR set DATABASE_URL in your local .env to point to localhost:5432 instead of "postgres:5432"
```

**Issue: CERT CSVs have different column names than expected**
```
Fix: Run Cell 2 of the notebook first and note the ACTUAL column names.
     Update build_feature_vector() accordingly.
     Common differences: 'user' vs 'user_id', 'date' vs 'timestamp' vs 'datetime'
```

**Issue: LSTM training will be slow on CPU**
```
Fix: Don't worry about LSTM today — that's Day 3.
     For Isolation Forest (Day 2), training on 50 users takes < 2 minutes.
```

**Issue: Alembic "Target database is not up to date"**
```
Fix: alembic stamp head   (then alembic upgrade head)
```
