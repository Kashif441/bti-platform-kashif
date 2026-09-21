"""
app/api/v1/endpoints/baseline.py
M2 Baseline Management Endpoints
"""
import logging
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services.baseline_service import BaselineService

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/baseline", tags=["Baseline — M2"])


class BaselineOut(BaseModel):
    user_id:             str
    baseline_dimensions: Dict[str, Any]
    days_of_data:        int
    cold_start:          bool   # True if < 3 days (Signal B down-weighted by 0.5)


class BaselineResetOut(BaseModel):
    user_id: str
    message: str


@router.get("/{user_id}", response_model=BaselineOut)
def get_baseline(user_id: str, db: Session = Depends(get_db)):
    """
    GET /api/v1/baseline/{user_id}
    Returns stored baseline dimensions (μ, σ per feature) and cold-start flag.
    """
    svc = BaselineService(db)
    baseline = svc.get_baseline(user_id)
    if baseline is None:
        raise HTTPException(
            status_code=404,
            detail=f"No baseline for '{user_id}'. Run /recompute first.",
        )
    days = baseline.get("days_of_data", 0)
    return BaselineOut(
        user_id=user_id,
        baseline_dimensions=baseline.get("dimensions", {}),
        days_of_data=days,
        cold_start=(days < 3),
    )


@router.post("/{user_id}/reset", response_model=BaselineResetOut)
def reset_baseline(user_id: str, db: Session = Depends(get_db)):
    """
    POST /api/v1/baseline/{user_id}/reset
    Clears baseline — use when user changes role or department.
    Next nightly job or /recompute will rebuild it.
    """
    svc = BaselineService(db)
    svc.reset_baseline(user_id)
    logger.info("Baseline reset for user %s", user_id)
    return BaselineResetOut(
        user_id=user_id,
        message=f"Baseline cleared for '{user_id}'. Recompute next nightly run.",
    )


@router.post("/{user_id}/recompute", response_model=BaselineOut)
def recompute_baseline(user_id: str, db: Session = Depends(get_db)):
    """
    POST /api/v1/baseline/{user_id}/recompute
    On-demand 14-day rolling recompute (normally runs nightly via scheduler).
    """
    svc = BaselineService(db)
    baseline = svc.recompute_baseline(user_id)
    days = baseline.get("days_of_data", 0)
    return BaselineOut(
        user_id=user_id,
        baseline_dimensions=baseline.get("dimensions", {}),
        days_of_data=days,
        cold_start=(days < 3),
    )