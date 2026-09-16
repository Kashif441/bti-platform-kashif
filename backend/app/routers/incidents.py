from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional, List
from app.database import get_db
from app.services.incident_service import IncidentService

router = APIRouter(prefix="/api/v1/incidents", tags=["incidents"])

class IncidentCreate(BaseModel):
    case_number: str
    user_id: str
    risk_score: float
    summary: str
    severity: Optional[str] = None

class IncidentStatusUpdate(BaseModel):
    status: str

class IncidentAssign(BaseModel):
    assigned_to: str

class IncidentResponse(BaseModel):
    id: int
    case_number: str
    user_id: str
    risk_score: float
    severity: str
    status: str
    assigned_to: Optional[str]
    summary: str
    created_at: Optional[str]
    updated_at: Optional[str]

    class Config:
        from_attributes = True

@router.post("/", response_model=IncidentResponse)
def create_incident(data: IncidentCreate, db: Session = Depends(get_db)):
    service = IncidentService(db)
    incident = service.create_incident(**data.dict())
    return incident

@router.get("/", response_model=List[IncidentResponse])
def list_incidents(
    status: Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    assigned_to: Optional[str] = Query(None),
    limit: int = Query(50, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    service = IncidentService(db)
    return service.list_incidents(status=status, severity=severity, assigned_to=assigned_to, limit=limit, offset=offset)

@router.get("/{incident_id}", response_model=IncidentResponse)
def get_incident(incident_id: int, db: Session = Depends(get_db)):
    service = IncidentService(db)
    incident = service.get_incident(incident_id)
    if not incident:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident

@router.put("/{incident_id}/status", response_model=IncidentResponse)
def update_status(incident_id: int, data: IncidentStatusUpdate, db: Session = Depends(get_db)):
    service = IncidentService(db)
    try:
        incident = service.update_status(incident_id, data.status)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not incident:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident

@router.put("/{incident_id}/assign", response_model=IncidentResponse)
def assign_incident(incident_id: int, data: IncidentAssign, db: Session = Depends(get_db)):
    service = IncidentService(db)
    incident = service.assign_incident(incident_id, data.assigned_to)
    if not incident:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident
