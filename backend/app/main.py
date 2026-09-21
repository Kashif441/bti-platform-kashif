from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import logging

from app.core.config import settings
from app.api.v1.router import api_router
from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService
from app.services.scheduler import start_scheduler, stop_scheduler

logger = logging.getLogger("bti.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting BTI Platform...")
    
    # --- 1. Startup: Initialize ML Services ---
    try:
        app.state.if_service = IsolationForestService.get_instance()
        app.state.lstm_service = LSTMService.get_instance()
        logger.info("✅ ML Services initialized successfully in app.state.")
    except Exception as e:
        logger.warning(f"⚠️ ML Services startup warning (check artifacts directory): {e}")

    # --- 2. Startup: Background Scheduler (Nightly Baselines) ---
    scheduler = None
    try:
        scheduler = start_scheduler(app)
    except Exception as e:
        logger.warning(f"⚠️ Scheduler startup warning: {e}")

    yield

    # --- 3. Shutdown: Clean up Scheduler ---
    if scheduler:
        stop_scheduler(scheduler)
    logger.info("Shutting down BTI Platform...")


app = FastAPI(
    title="Behavioral Threat Intelligence (BTI)",
    description="SME-Focused Risk, Threat and Detection Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "*",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "BTI Backend"}


app.include_router(api_router, prefix="/api/v1")
