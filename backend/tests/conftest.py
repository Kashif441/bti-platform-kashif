import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.core.database import Base

# Use in-memory SQLite for testing
SQLALCHEMY_DATABASE_URL = "sqlite:///:memory:"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False}
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Import all models to ensure they are registered with Base metadata
from app.models.user import User
from app.models.event import NormalizedEvent
from app.models.baseline import UserBaseline
from app.models.risk import RiskScore
from app.models.incident import IncidentCase
from app.models.alert import Alert
from app.models.explain import EventExplanation
from app.models.feedback import AnalystFeedback
from app.models.audit import AuditLog

@pytest.fixture(scope="function")
def db_session():
    Base.metadata.create_all(bind=engine)
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)
