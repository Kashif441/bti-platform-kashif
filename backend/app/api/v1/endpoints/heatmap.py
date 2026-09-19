from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.services.heatmap_service import aggregate_by_department, get_department_trend
from app.core.security import get_current_user, require_role
from app.models.user import User

router = APIRouter()

@router.get("/departments")
async def get_heatmap_departments(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'hod']))
):
    return aggregate_by_department(db, force_refresh=False)

@router.get("/refresh")
async def refresh_heatmap(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'hod']))
):
    return aggregate_by_department(db, force_refresh=True)

@router.get("/departments/{department}/trend")
async def get_heatmap_trend(
    department: str,
    date_from: str = Query(..., alias="from"),
    date_to: str = Query(..., alias="to"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'hod']))
):
    return get_department_trend(db, department, date_from, date_to)
