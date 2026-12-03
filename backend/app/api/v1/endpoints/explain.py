"""
app/api/v1/endpoints/explain.py
M5 Explainability Endpoints - SHAP feature attributions and MITRE ATT&CK mapping.
"""
import logging
from typing import Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.explain import EventExplanation
from app.models.risk import RiskScore
from app.models.user import User
from app.api.v1.endpoints.auth import get_current_user
from app.services.access import require_roles, require_activity_viewer, STAFF_ROLES
from app.services.risk_engine import sigmoid_transform, to_display_score

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Explainability - M5"])


def _score_for(rs: Optional[RiskScore]):
    if not rs or rs.raw_score_r is None:
        return None, None
    return to_display_score(sigmoid_transform(rs.raw_score_r)), str(getattr(rs.risk_band, "value", rs.risk_band))


def _record_to_dict(record: EventExplanation, display_score: Optional[int] = None, risk_band: Optional[str] = None) -> dict:
    """Map EventExplanation DB columns to the API response shape."""
    return {
        "risk_score_id":    record.risk_score_id,
        "user_id":          record.user_id,
        "display_score":    display_score,
        "risk_band":        risk_band,
        # DB column is top_reasons; API key is top_features
        "top_features":     record.top_reasons or [],
        # DB column is plain_language_summary; API key is executive_summary
        "executive_summary": record.plain_language_summary or "",
        "mitre_ttps":       record.mitre_ttps or [],
    }


class ExplainEventIn(BaseModel):
    user_id: str
    risk_score_id: Optional[int] = None
    features: Dict[str, Any] = {}


@router.post("/event", status_code=200)
def explain_event(body: ExplainEventIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Trigger SHAP explanation for a feature vector. Persists result if risk_score_id provided."""
    require_roles(current_user, STAFF_ROLES)
    try:
        from app.services.user_explainer import explain_features
        from app.services.mitre_mapper import map_top_features_to_ttps
        from app.services.explanation_formatter import generate_plain_language_summary
        from app.services.risk_engine import classify_band

        shap_res = explain_features(body.features)
        top_features = shap_res["top_features"]
        display = int(round(shap_res["probability"] * 100))

        ttps = map_top_features_to_ttps(top_features)
        summary = generate_plain_language_summary(
            user_id=body.user_id,
            display_score=display,
            risk_band=classify_band(display),
            top_features=top_features,
        )

        if body.risk_score_id:
            existing = db.query(EventExplanation).filter(
                EventExplanation.risk_score_id == body.risk_score_id
            ).first()
            if not existing:
                db.add(EventExplanation(
                    risk_score_id=body.risk_score_id,
                    user_id=body.user_id,
                    plain_language_summary=summary,
                    top_reasons=top_features,
                    mitre_ttps=ttps,
                ))
                db.commit()

        return {
            "user_id": body.user_id,
            "top_features": top_features,
            "executive_summary": summary,
            "mitre_ttps": ttps,
        }
    except Exception as e:
        logger.error(f"explain_event error: {e}")
        raise HTTPException(status_code=500, detail=f"Explanation failed: {e}")


@router.get("/{risk_score_id}/mitre", status_code=200)
def get_mitre_for_risk_score(risk_score_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Return MITRE ATT&CK TTP mapping for a specific risk_score_id."""
    require_roles(current_user, STAFF_ROLES)
    try:
        record = db.query(EventExplanation).filter(
            EventExplanation.risk_score_id == risk_score_id
        ).first()
        if record and record.mitre_ttps:
            return {"risk_score_id": risk_score_id, "mitre_ttps": record.mitre_ttps}
    except Exception as e:
        logger.error(f"MITRE lookup error for risk_score {risk_score_id}: {e}")

    return {"risk_score_id": risk_score_id, "mitre_ttps": []}


@router.get("/user/{user_id}", status_code=200)
def get_user_explanation(user_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_activity_viewer(current_user, user_id)
    try:
        record = (
            db.query(EventExplanation)
            .filter(EventExplanation.user_id == user_id)
            .order_by(EventExplanation.id.desc())
            .first()
        )
        if not record:
            from app.services.user_explainer import generate_user_explanation
            record = generate_user_explanation(db, user_id)
        if record:
            rs = db.query(RiskScore).filter(RiskScore.id == record.risk_score_id).first()
            return _record_to_dict(record, *_score_for(rs))
    except Exception as e:
        db.rollback()
        logger.error(f"Explain lookup error for {user_id}: {e}")

    raise HTTPException(status_code=404, detail=f"No risk score or recorded activity for '{user_id}' to explain yet.")


@router.get("/{risk_score_id}", status_code=200)
def get_explanation_by_id(risk_score_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    require_roles(current_user, STAFF_ROLES)
    try:
        record = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
        if record:
            rs = db.query(RiskScore).filter(RiskScore.id == risk_score_id).first()
            return _record_to_dict(record, *_score_for(rs))
    except Exception as e:
        logger.error(f"Explain by id error for {risk_score_id}: {e}")

    raise HTTPException(status_code=404, detail=f"No explanation recorded for risk score {risk_score_id}.")
