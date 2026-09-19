from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from datetime import datetime
from app.core.database import get_db
from app.models.baseline import UserBaseline
from app.models.user import User
from app.schemas.baseline_schema import BaselineResponse, DeviationResponse, ResetRequest, ResetResponse
from app.services.baseline_service import compute_baseline_for_user, compute_deviation
from app.core.security import get_current_user, require_role
# Note: audit_service would be implemented by Hamza, we will mock the call here as per spec.

router = APIRouter()

def write_audit_mock(actor, action, entity_type, entity_id, detail):
    print(f"AUDIT LOG: {actor} performed {action} on {entity_type} {entity_id}. Details: {detail}")

@router.get("/{user_id}", response_model=BaselineResponse)
async def get_user_baseline(
    user_id: str, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'team_lead', 'hod', 'analyst']))
):
    baseline = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
    if not baseline:
        raise HTTPException(status_code=404, detail="Baseline not found")
    return baseline

@router.post("/{user_id}/recompute", response_model=BaselineResponse)
async def recompute_user_baseline(
    user_id: str, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager']))
):
    baseline = compute_baseline_for_user(db, user_id)
    if not baseline:
        raise HTTPException(status_code=404, detail="Not enough data to compute baseline")
    return baseline

@router.get("/{user_id}/deviation", response_model=DeviationResponse)
async def get_baseline_deviation(
    user_id: str,
    event_id: int = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'analyst']))
):
    baseline = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
    if not baseline:
        raise HTTPException(status_code=404, detail="Baseline not found")
    
    # In reality, fetch actual metrics for the event or current day
    # Mocking current state for deviation calculation
    current_metrics = {
        "file_access": 15,
        "login_time": 9.5,
        "session_duration_min": 300.0
    }
    
    return compute_deviation(baseline, current_metrics)

@router.post("/{user_id}/reset", response_model=ResetResponse)
async def reset_user_baseline(
    user_id: str,
    payload: ResetRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager']))
):
    baseline = db.query(UserBaseline).filter(UserBaseline.user_id == user_id).first()
    if baseline:
        db.delete(baseline)
        db.commit()
    
    write_audit_mock(
        actor=current_user.email,
        action="reset_baseline",
        entity_type="user",
        entity_id=user_id,
        detail={"reason": payload.reason}
    )
    
    return {
        "status": "reset_successful",
        "user_id": user_id,
        "reset_at": datetime.utcnow()
    }
