"""
app/api/v1/endpoints/hunt.py
M5.1 Threat Hunting Endpoint.
"""
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.schemas.hunt import ThreatHuntRequest, ThreatHuntResponse
from app.services.nlp_service import execute_threat_hunt
from app.services.access import require_roles, STAFF_ROLES

router = APIRouter(tags=["Threat Hunting - M5.1"])


@router.post("/query", response_model=ThreatHuntResponse, status_code=status.HTTP_200_OK)
def hunt_threats(
    payload: ThreatHuntRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    POST /api/v1/hunt/query
    Converts analyst plain text search into SQL filters and returns matching timeline events.
    """
    require_roles(current_user, STAFF_ROLES)
    result = execute_threat_hunt(db, query=payload.query, limit=payload.limit)
    return result