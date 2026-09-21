import pytest
from app.core.security import create_access_token, verify_token
from app.models.user import User, UserRole

def test_create_and_verify_token():
    token = create_access_token({"sub": "test@acme.com", "role": UserRole.admin.value})
    payload = verify_token(token)
    assert payload["sub"] == "test@acme.com"
    assert payload["role"] == "admin"

def test_verify_token_invalid():
    with pytest.raises(Exception):
        verify_token("invalid.token.string")
