"""
app/models/connector.py
Persists connector configuration and connection state.
"""
from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime
from sqlalchemy.dialects.postgresql import JSONB
from app.core.database import Base


class ConnectorConfig(Base):
    __tablename__ = "connector_configs"

    id            = Column(Integer, primary_key=True, index=True)
    connector_id  = Column(String, unique=True, nullable=False, index=True)  # vpn|gitlab|slack|jira|gdrive
    status        = Column(String, default="disconnected")  # disconnected|configured|connected|error
    credentials   = Column(JSONB, nullable=True)   # stored config (tokens, URLs, etc.)
    webhook_id    = Column(String, nullable=True)  # external webhook ID for deregistration
    webhook_url   = Column(String, nullable=True)  # BTI endpoint the service should POST to
    last_event_at = Column(DateTime, nullable=True)
    connected_at  = Column(DateTime, nullable=True)
    error_message = Column(String, nullable=True)
