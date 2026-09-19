from pydantic import BaseModel, Field
from typing import Dict, Any, Optional
from datetime import datetime

class WebhookVPNEvent(BaseModel):
    user_email: str
    action: str
    device_id: Optional[str] = None
    ip_address: Optional[str] = None
    timestamp: datetime

class WebhookGitLabEvent(BaseModel):
    user_email: str
    event_name: str
    project: str
    repository: str
    commit_count: Optional[int] = 0
    timestamp: datetime

class WebhookGDriveEvent(BaseModel):
    actor_email: str
    event_type: str
    doc_id: str
    doc_title: str
    timestamp: datetime

class WebhookJiraEvent(BaseModel):
    webhookEvent: str
    issue_event_type_name: str
    user: Dict[str, Any]
    issue: Dict[str, Any]
    timestamp: datetime

class WebhookSlackEvent(BaseModel):
    event_type: str
    user: str
    channel: str
    file_id: Optional[str] = None
    timestamp: datetime

class NormalizedEventCreate(BaseModel):
    user_id: int
    source: str
    event_type: str
    resource_identifier: Optional[str] = None
    event_time: datetime
    metadata: Dict[str, Any] = Field(default_factory=dict)
