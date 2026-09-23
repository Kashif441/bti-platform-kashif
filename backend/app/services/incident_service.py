from typing import Optional, List, Dict, Any
from datetime import datetime
from sqlalchemy.orm import Session
from sqlalchemy import desc
from app.models.incident import IncidentCase, IncidentSeverity, IncidentStatus
import logging

logger = logging.getLogger("bti.incidents")

class IncidentService:
    def __init__(self, db: Session):
        self.db = db

    def create_incident(self, case_number: str, user_id: str, risk_score: float, summary: str, severity: Optional[str] = None) -> IncidentCase:
        if severity is None:
            severity = self._calculate_severity(risk_score)

        incident = IncidentCase(
            case_number=case_number, user_id=user_id, risk_score=risk_score,
            severity=severity, status=IncidentStatus.OPEN.value, summary=summary,
        )
        self.db.add(incident)
        self.db.commit()
        self.db.refresh(incident)
        return incident

    def get_incident(self, incident_id: int) -> Optional[IncidentCase]:
        return self.db.query(IncidentCase).filter(IncidentCase.id == incident_id).first()

    def list_incidents(self, status: Optional[str] = None, severity: Optional[str] = None, assigned_to: Optional[str] = None, limit: int = 50, offset: int = 0) -> List[IncidentCase]:
        query = self.db.query(IncidentCase)
        if status:
            query = query.filter(IncidentCase.status == status)
        if severity:
            query = query.filter(IncidentCase.severity == severity)
        if assigned_to:
            query = query.filter(IncidentCase.assigned_to == assigned_to)
        return query.order_by(desc(IncidentCase.created_at)).offset(offset).limit(limit).all()

    def update_status(self, incident_id: int, new_status: str) -> Optional[IncidentCase]:
        incident = self.get_incident(incident_id)
        if not incident:
            return None

        valid_transitions = {
            "open": ["investigating", "dismissed"],
            "investigating": ["contained", "resolved", "dismissed"],
            "contained": ["resolved", "investigating"],
            "resolved": [],
            "dismissed": [],
        }
        allowed = valid_transitions.get(incident.status, [])
        if new_status not in allowed:
            raise ValueError(f"Cannot transition from '{incident.status}' to '{new_status}'")

        incident.status = new_status
        incident.updated_at = datetime.utcnow()
        self.db.commit()
        self.db.refresh(incident)
        return incident

    def assign_incident(self, incident_id: int, analyst: str) -> Optional[IncidentCase]:
        incident = self.get_incident(incident_id)
        if not incident:
            return None
        incident.assigned_to = analyst
        if incident.status == "open":
            incident.status = "investigating"
        incident.updated_at = datetime.utcnow()
        self.db.commit()
        self.db.refresh(incident)
        return incident

    def _calculate_severity(self, risk_score: float) -> str:
        if risk_score >= 0.9: return "critical"
        elif risk_score >= 0.75: return "high"
        elif risk_score >= 0.5: return "medium"
        return "low"
