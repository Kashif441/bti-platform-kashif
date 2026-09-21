from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List
from app.core.database import get_db
from app.models.asset import AssetRegistry
from app.models.user import User
from app.schemas.asset_schema import AssetCreate, AssetUpdate, AssetResponse
from app.services.asset_service import calculate_d_score
from app.core.security import require_role

router = APIRouter()

@router.post("/register", response_model=AssetResponse)
async def register_asset(
    asset_in: AssetCreate, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin']))
):
    existing_asset = db.query(AssetRegistry).filter(AssetRegistry.resource_identifier == asset_in.resource_identifier).first()
    if existing_asset:
        raise HTTPException(status_code=400, detail="Asset already registered")
        
    new_asset = AssetRegistry(
        resource_identifier=asset_in.resource_identifier,
        resource_type=asset_in.resource_type,
        sensitivity_tier=asset_in.sensitivity_tier,
        d_score=calculate_d_score(asset_in.sensitivity_tier),
        created_by=current_user.id
    )
    db.add(new_asset)
    db.commit()
    db.refresh(new_asset)
    return new_asset

@router.get("", response_model=List[AssetResponse])
async def list_assets(
    tier: int = None, 
    resource_type: str = None, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'team_lead', 'hod', 'analyst']))
):
    query = db.query(AssetRegistry)
    if tier is not None:
        query = query.filter(AssetRegistry.sensitivity_tier == tier)
    if resource_type:
        query = query.filter(AssetRegistry.resource_type == resource_type)
        
    return query.all()

@router.get("/{asset_id}", response_model=AssetResponse)
async def get_asset(
    asset_id: int, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin', 'manager', 'team_lead', 'hod', 'analyst']))
):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    return asset

@router.put("/{asset_id}", response_model=AssetResponse)
async def update_asset(
    asset_id: int, 
    asset_in: AssetUpdate, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin']))
):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
        
    if asset_in.resource_type is not None:
        asset.resource_type = asset_in.resource_type
    if asset_in.sensitivity_tier is not None:
        asset.sensitivity_tier = asset_in.sensitivity_tier
        asset.d_score = calculate_d_score(asset_in.sensitivity_tier)
        
    db.commit()
    db.refresh(asset)
    return asset

@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_asset(
    asset_id: int, 
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(['admin']))
):
    asset = db.query(AssetRegistry).filter(AssetRegistry.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
        
    db.delete(asset)
    db.commit()
    return None

@router.post("/simulate")
async def simulate_asset_events(
    event_count: int = 500,
    seed: int = 42,
    current_user: User = Depends(require_role(['admin']))
):
    # Triggers background synthesis
    return {
        "status": "started",
        "job_id": "asset-sim-01"
    }
