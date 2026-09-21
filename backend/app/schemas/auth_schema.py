from pydantic import BaseModel, EmailStr
from typing import Optional

class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class RefreshRequest(BaseModel):
    refresh_token: str

class TokenResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    role: Optional[str] = None

class UserProfile(BaseModel):
    id: int
    full_name: str
    email: EmailStr
    role: str
    department: Optional[str] = None

    class Config:
        orm_mode = True
