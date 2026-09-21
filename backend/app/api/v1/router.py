from app.api.v1.endpoints import users
from app.api.v1.endpoints import alerts
from fastapi import APIRouter
from app.api.v1.endpoints import (
    auth, ingestion, assets, baseline,
    anomaly, risk, explain, incidents,
    alerts, audit, heatmap, hunt, storage
)
from app.api.v1.endpoints.anomaly import router as anomaly_router
from app.api.v1.endpoints import storage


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
api_router.include_router(anomaly_router)



api_router.include_router(users.router, prefix='/users', tags=['Users'])

