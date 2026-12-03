from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, Boolean
from app.core.database import Base


class AgentToken(Base):
    __tablename__ = "agent_tokens"

    id         = Column(Integer, primary_key=True, index=True)
    user_id    = Column(String, nullable=False, index=True)
    # Stores HMAC-SHA256(plaintext_token, DB_HMAC_SECRET) - never the plaintext itself.
    # String(64) is sufficient: SHA-256 hex digest is exactly 64 characters.
    token      = Column(String(64), nullable=False, unique=True, index=True)
    issued_at  = Column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    is_revoked = Column(Boolean, default=False, nullable=False)
    label      = Column(String(128), nullable=True)  # e.g. machine name
