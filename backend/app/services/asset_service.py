from sqlalchemy.orm import Session
from app.models.asset import AssetRegistry

TIER_SCORE_MAP = {
    1: 1.0,  # Critical: Source code repos, payroll database, production credentials, PII
    2: 0.7,  # Confidential: Project roadmaps, HR records, internal financial statements
    3: 0.4,  # Internal: Wikis, general engineering docs, internal Slack channels (Default)
    4: 0.1   # Public: Published documentation, marketing assets, public repos
}

def enrich_event_with_tier(db: Session, resource_identifier: str) -> tuple[int, float]:
    if not resource_identifier:
        return 3, TIER_SCORE_MAP[3]
        
    asset = db.query(AssetRegistry).filter(
        AssetRegistry.resource_identifier == resource_identifier
    ).first()
    
    if asset:
        return asset.sensitivity_tier, asset.d_score
    
    # Fallback to Tier 3 (Internal)
    return 3, TIER_SCORE_MAP[3]

def calculate_d_score(tier: int) -> float:
    return TIER_SCORE_MAP.get(tier, 0.4)
