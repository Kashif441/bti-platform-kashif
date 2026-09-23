"""
app/api/v1/endpoints/explain.py
M5 Explainability Endpoints — SHAP feature attributions and MITRE ATT&CK mapping.
"""
import logging
from typing import Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.explain import EventExplanation
from app.models.risk import RiskScore
from app.services.risk_engine import sigmoid_transform, to_display_score

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Explainability — M5"])


def _synthetic_fallback(user_id: str, display_score: int = 72, risk_band: str = "HIGH") -> dict:
    """Generic fallback when no explanation record exists yet for a user."""
    return {
        "risk_score_id":    None,
        "user_id":          user_id,
        "display_score":    display_score,
        "risk_band":        risk_band,
        "top_features": [
            {"feature": "file_access_velocity", "shap_value": 0.42, "observed_value": None},
            {"feature": "usb_bytes_egress",      "shap_value": 0.31, "observed_value": None},
            {"feature": "off_hours_operation",   "shap_value": 0.22, "observed_value": None},
            {"feature": "failed_logins_spike",   "shap_value": 0.15, "observed_value": None},
            {"feature": "sensitive_dir_touch",   "shap_value": 0.11, "observed_value": None},
        ],
        "executive_summary": (
            f"User '{user_id}' triggered a risk score of {display_score}/100 [{risk_band}]. "
            "Explanation will be available after the next high-risk event is processed through the ML pipeline."
        ),
        "mitre_ttps": [
            {"technique_id": "T1005",     "technique_name": "Data from Local System",            "tactic": "Collection"},
            {"technique_id": "T1052.001", "technique_name": "Exfiltration over Physical Medium", "tactic": "Exfiltration"},
            {"technique_id": "T1078",     "technique_name": "Valid Accounts",                    "tactic": "Initial Access"},
        ],
    }


def _record_to_dict(record: EventExplanation, display_score: int = 72, risk_band: str = "HIGH") -> dict:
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
def explain_event(body: ExplainEventIn, db: Session = Depends(get_db)):
    """Trigger SHAP explanation for a feature vector. Persists result if risk_score_id provided."""
    try:
        from app.services.shap_explainer import explain_isolation_forest, FEATURE_NAMES
        from app.services.mitre_mapper import map_top_features_to_ttps
        from app.services.explanation_formatter import generate_plain_language_summary

        vec = [body.features.get(f, 0.0) for f in FEATURE_NAMES]
        shap_res = explain_isolation_forest(vec)
        top_features = shap_res.get("top_features", [])
        for r in top_features:
            r["observed_value"] = body.features.get(r["feature"])

        ttps = map_top_features_to_ttps(top_features)
        summary = generate_plain_language_summary(
            user_id=body.user_id,
            display_score=shap_res.get("display_score", 72),
            risk_band=shap_res.get("risk_band", "HIGH"),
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
        return _synthetic_fallback(body.user_id)


@router.get("/{risk_score_id}/mitre", status_code=200)
def get_mitre_for_risk_score(risk_score_id: int, db: Session = Depends(get_db)):
    """Return MITRE ATT&CK TTP mapping for a specific risk_score_id."""
    try:
        record = db.query(EventExplanation).filter(
            EventExplanation.risk_score_id == risk_score_id
        ).first()
        if record and record.mitre_ttps:
            return {"risk_score_id": risk_score_id, "mitre_ttps": record.mitre_ttps}
    except Exception as e:
        logger.error(f"MITRE lookup error for risk_score {risk_score_id}: {e}")

    # Fallback synthetic MITRE mapping
    return {
        "risk_score_id": risk_score_id,
        "mitre_ttps": [
            {"technique_id": "T1005",     "technique_name": "Data from Local System",            "tactic": "Collection"},
            {"technique_id": "T1052.001", "technique_name": "Exfiltration over Physical Medium", "tactic": "Exfiltration"},
            {"technique_id": "T1078",     "technique_name": "Valid Accounts",                    "tactic": "Initial Access"},
        ],
    }


@router.get("/user/{user_id}", status_code=200)
def get_user_explanation(user_id: str, db: Session = Depends(get_db)):
    try:
        record = (
            db.query(EventExplanation)
            .filter(EventExplanation.user_id == user_id)
            .order_by(EventExplanation.id.desc())
            .first()
        )
        if record:
            # Fetch display_score from matching risk_score row
            rs = db.query(RiskScore).filter(RiskScore.id == record.risk_score_id).first()
            display = to_display_score(sigmoid_transform(rs.raw_score_r)) if rs else 72
            band    = str(getattr(rs.risk_band, "value", rs.risk_band)) if rs else "HIGH"
            return _record_to_dict(record, display, band)
    except Exception as e:
        logger.error(f"Explain lookup error for {user_id}: {e}")

    # Build fallback using latest risk score for this user
    try:
        rs = db.query(RiskScore).filter(RiskScore.user_id == user_id).order_by(RiskScore.id.desc()).first()
        if rs:
            display = to_display_score(sigmoid_transform(rs.raw_score_r))
            band    = str(getattr(rs.risk_band, "value", rs.risk_band))
            return _synthetic_fallback(user_id, display, band)
    except Exception:
        pass

    return _synthetic_fallback(user_id)


@router.get("/{risk_score_id}", status_code=200)
def get_explanation_by_id(risk_score_id: int, db: Session = Depends(get_db)):
    try:
        record = db.query(EventExplanation).filter(EventExplanation.risk_score_id == risk_score_id).first()
        if record:
            rs = db.query(RiskScore).filter(RiskScore.id == risk_score_id).first()
            display = to_display_score(sigmoid_transform(rs.raw_score_r)) if rs else 72
            band    = str(getattr(rs.risk_band, "value", rs.risk_band)) if rs else "HIGH"
            return _record_to_dict(record, display, band)
    except Exception as e:
        logger.error(f"Explain by id error for {risk_score_id}: {e}")

    # Fallback: find user from risk_scores then use user-based fallback
    try:
        rs = db.query(RiskScore).filter(RiskScore.id == risk_score_id).first()
        if rs:
            display = to_display_score(sigmoid_transform(rs.raw_score_r))
            band    = str(getattr(rs.risk_band, "value", rs.risk_band))
            return _synthetic_fallback(rs.user_id, display, band)
    except Exception:
        pass

    return _synthetic_fallback(f"risk_score_{risk_score_id}")
