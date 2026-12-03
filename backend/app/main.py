from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import logging

from app.core.config import settings
from app.core.token_utils import validate_startup_config
from app.api.v1.router import api_router
from app.services.isolation_forest_service import IsolationForestService
from app.services.lstm_service import LSTMService
from app.services.xgboost_service import XGBoostService
from app.services.scheduler import start_scheduler, stop_scheduler

logger = logging.getLogger("bti.main")


def _seed_default_users():
    """Create default SOC users on first startup if the users table is empty."""
    try:
        from app.core.database import SessionLocal
        from app.core.security import hash_password
        from app.models.user import User, UserRole, Department

        db = SessionLocal()
        try:
            if db.query(User).count() > 0:
                return  # already seeded

            # Create departments
            dept_names = ["Finance & Research", "Engineering", "IT Operations", "Executive & Admin"]
            depts = {}
            for name in dept_names:
                existing = db.query(Department).filter(Department.name == name).first()
                if not existing:
                    d = Department(name=name)
                    db.add(d)
                    db.flush()
                    depts[name] = d
                else:
                    depts[name] = existing

            # Default users: email / password / role / department
            seed_users = [
                ("analyst@bti.local",   "password",   UserRole.analyst,  "Engineering"),
                ("ithead@bti.local",    "password",   UserRole.it_head,  "Finance & Research"),
                ("admin@bti.local",     "password",   UserRole.admin,    "Executive & Admin"),
                # Zara - Finance demo persona (high-risk user referenced in scenarios)
                ("zara.ali@bti.local",  "password",   UserRole.analyst,  "Finance & Research"),
                # Employee - lowest role, can only submit recovery requests
                ("employee@bti.local",  "password",   UserRole.employee, "Engineering"),
            ]
            for email, pwd, role, dept_name in seed_users:
                full_name = email.split("@")[0].replace(".", " ").title()
                u = User(
                    full_name=full_name,
                    email=email,
                    hashed_password=hash_password(pwd),
                    role=role,
                    department_id=depts[dept_name].id,
                )
                db.add(u)

            db.commit()
            logger.info("✅ Default SOC users seeded (analyst/ithead/admin/employee @bti.local - password: 'password')")
        finally:
            db.close()
    except Exception as e:
        logger.warning(f"⚠️ User seeding skipped: {e}")



@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- Startup gate: fail immediately if DB_HMAC_SECRET is absent or too short ---
    # This check runs before any other startup step so the app never starts in a
    # state where token validation would fail at request time.
    validate_startup_config()
    logger.info("✅ DB_HMAC_SECRET configured.")

    logger.info("Starting BTI Platform...")

    # --- 0. Startup: Ensure connector_configs table exists ---
    try:
        from app.core.database import engine
        from app.models.connector import ConnectorConfig
        ConnectorConfig.__table__.create(engine, checkfirst=True)
    except Exception as e:
        logger.warning(f"⚠️ ConnectorConfig table creation skipped: {e}")

    # --- 0b. Startup: Seed default users ---
    _seed_default_users()

    # --- 1. Startup: Initialize ML Services ---
    try:
        app.state.if_service = IsolationForestService.get_instance()
        logger.info("✅ IsolationForest service loaded.")
    except Exception as e:
        logger.warning(f"⚠️ IsolationForest load warning: {e}")

    try:
        app.state.xgb_service = XGBoostService.get_instance()
        logger.info("✅ XGBoost service loaded.")
    except Exception as e:
        logger.warning(f"⚠️ XGBoost load warning: {e}")

    try:
        app.state.lstm_service = LSTMService.get_instance()
        logger.info("✅ LSTM service loaded.")
    except Exception as e:
        logger.warning(f"⚠️ LSTM load warning: {e}")

    # --- 1b. Startup: Initialize SHAP Explainers ---
    try:
        import numpy as np
        from app.services.shap_explainer import init_shap_explainers, FEATURE_NAMES
        if_model   = app.state.if_service.model   if hasattr(app.state, 'if_service')   else None
        lstm_model = app.state.lstm_service.model if hasattr(app.state, 'lstm_service') else None

        # Build background data for LSTM GradientExplainer: 50 zero-mean sequences (10 timesteps × 13 features)
        lstm_background = None
        if lstm_model is not None:
            try:
                lstm_svc = app.state.lstm_service
                scaler   = getattr(lstm_svc, 'scaler', None)
                n_feat   = len(FEATURE_NAMES)
                raw_bg   = np.zeros((50, 10, n_feat), dtype=np.float32)
                if scaler is not None:
                    flat = raw_bg.reshape(-1, n_feat)
                    flat = scaler.transform(flat)
                    lstm_background = flat.reshape(50, 10, n_feat).astype(np.float32)
                else:
                    lstm_background = raw_bg
            except Exception as bg_err:
                logger.warning(f"⚠️ LSTM background data build failed: {bg_err}")

        init_shap_explainers(if_model, lstm_model, background_data=lstm_background)
        logger.info("✅ SHAP Explainers initialized (IF + LSTM)." if lstm_background is not None else "✅ SHAP TreeExplainer initialized (IF only).")
    except Exception as e:
        logger.warning(f"⚠️ SHAP initialization warning: {e}")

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

def _build_cors_origins() -> list:
    """Return an explicit list of allowed origins - never includes wildcard '*'."""
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ]
    # Add the configured FRONTEND_URL if it differs from the defaults above.
    frontend_url = getattr(settings, "FRONTEND_URL", "").rstrip("/")
    if frontend_url and frontend_url not in origins:
        origins.append(frontend_url)
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=_build_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "BTI Backend"}


app.include_router(api_router, prefix="/api/v1")



# --- BTI Universal CORS & Error Catching Middleware ---
@app.middleware("http")
async def universal_cors_middleware(request, call_next):
    if request.method == "OPTIONS":
        from starlette.responses import Response
        res = Response(status_code=200)
    else:
        try:
            res = await call_next(request)
        except Exception as exc:
            status_c = getattr(exc, "status_code", 500)
            detail = getattr(exc, "detail", str(exc))
            from starlette.responses import JSONResponse
            res = JSONResponse(status_code=status_c, content={"detail": detail})
    res.headers["Access-Control-Allow-Origin"] = "*"
    res.headers["Access-Control-Allow-Methods"] = "*"
    res.headers["Access-Control-Allow-Headers"] = "*"
    res.headers["Access-Control-Allow-Credentials"] = "true"
    return res
