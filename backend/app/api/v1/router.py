from fastapi import APIRouter
from app.api.v1.endpoints import (
    auth, ingestion, assets, baseline,
    anomaly, risk, explain, incidents,
    alerts, audit, heatmap, hunt, storage,
    users, usb, connector_config, reports, retrain, agent,
    departments,
)
from app.api.v1.endpoints.connectors import gitlab, slack, jira, gdrive, vpn, gmail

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
api_router.include_router(users.router,      prefix="/users",      tags=["Users"])
api_router.include_router(departments.router, prefix="/departments", tags=["Departments"])
api_router.include_router(usb.router,        prefix="/usb",        tags=["USB Activity"])
api_router.include_router(reports.router,    prefix="/reports",    tags=["Reports"])
api_router.include_router(retrain.router,    prefix="/admin",      tags=["Model Retraining"])
api_router.include_router(agent.router,      prefix="/agent",      tags=["Agent Provisioning"])

# ── Connector management (connect/disconnect/status) ─────────────────────────
api_router.include_router(connector_config.router, prefix="/connectors", tags=["Connector Management"])

# ── Real service connectors ───────────────────────────────────────────────────
api_router.include_router(gitlab.router,     prefix="/connectors",  tags=["Connector - GitLab"])
api_router.include_router(slack.router,      prefix="/connectors",  tags=["Connector - Slack"])
api_router.include_router(jira.router,       prefix="/connectors",  tags=["Connector - Jira"])
api_router.include_router(gdrive.router,     prefix="/connectors",  tags=["Connector - Google Drive"])
api_router.include_router(vpn.router,        prefix="/connectors",  tags=["Connector - VPN"])
api_router.include_router(gmail.router,      prefix="/connectors",  tags=["Connector - Gmail"])
