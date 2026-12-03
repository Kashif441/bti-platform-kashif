"""
app/core/token_utils.py
HMAC-SHA256 helpers for agent-token storage.

Rules:
- Never log, print, or return plaintext tokens or their digests.
- Raise RuntimeError if DB_HMAC_SECRET is absent or too short - never fall back silently.
- verify_token() uses constant-time comparison (hmac.compare_digest) to prevent timing
  attacks when comparing two digests directly.
- validate_agent_token() (in the API layer) hashes the incoming token and delegates
  comparison to a database equality query - it does NOT call hmac.compare_digest.
"""
import hashlib
import hmac
import os

_MIN_SECRET_LEN = 32


def _secret_bytes() -> bytes:
    secret = os.getenv("DB_HMAC_SECRET", "")
    if len(secret) < _MIN_SECRET_LEN:
        raise RuntimeError(
            f"DB_HMAC_SECRET is not configured or is too short "
            f"(minimum {_MIN_SECRET_LEN} characters). "
            "Set DB_HMAC_SECRET in the environment before provisioning or validating tokens."
        )
    return secret.encode("utf-8")


def hash_token(plaintext: str) -> str:
    """Return the HMAC-SHA256 hex digest of a plaintext token (64 hex chars).

    Raises RuntimeError if DB_HMAC_SECRET is not set.
    Raises ValueError if plaintext is empty.
    """
    if not plaintext:
        raise ValueError("Token plaintext must not be empty")
    return hmac.new(_secret_bytes(), plaintext.encode("utf-8"), hashlib.sha256).hexdigest()


def verify_token(incoming: str, stored_digest: str) -> bool:
    """Constant-time equality check: HMAC(incoming) == stored_digest.

    Uses hmac.compare_digest to prevent timing attacks when comparing two digests directly.
    Returns False (never raises) if either argument is empty.
    Raises RuntimeError if DB_HMAC_SECRET is not set.

    Note: this function is NOT called by validate_agent_token(), which delegates
    comparison to a database equality query instead.
    """
    if not incoming or not stored_digest:
        return False
    expected = hmac.new(_secret_bytes(), incoming.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, stored_digest)


_JWT_UNSAFE_VALUES = {"", "changeme", "secret", "jwt_secret", "your-secret-key"}
_JWT_MIN_LEN = 16


def validate_startup_config() -> None:
    """Eager startup gate - raises RuntimeError if any required secret is missing or unsafe.

    Checks:
      - DB_HMAC_SECRET: must be set and >= 32 characters.
      - JWT_SECRET_KEY: must be set, not a known placeholder, and >= 16 characters.

    Call once during application lifespan before serving requests.
    Never logs or returns secret values.
    """
    _secret_bytes()  # DB_HMAC_SECRET check - raises with a safe message if misconfigured

    jwt_key = os.getenv("JWT_SECRET_KEY", "")
    if jwt_key.lower() in _JWT_UNSAFE_VALUES or len(jwt_key) < _JWT_MIN_LEN:
        raise RuntimeError(
            "JWT_SECRET_KEY is not configured or is unsafe "
            f"(minimum {_JWT_MIN_LEN} characters, must not be a known placeholder). "
            "Set JWT_SECRET_KEY in .env before starting the application."
        )
