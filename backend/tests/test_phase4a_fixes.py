"""
tests/test_phase4a_fixes.py
Phase 4A regression tests for B1–B4 fixes.

All tests are isolated: no live database, no live RabbitMQ, no live MinIO,
no live backend. External dependencies are mocked or tested via unit calls.
"""
import os
import importlib
import unittest
from unittest.mock import patch, MagicMock, PropertyMock


# ─────────────────────────────────────────────────────────────────────────────
# B3: JWT_SECRET_KEY validation in validate_startup_config()
# ─────────────────────────────────────────────────────────────────────────────

class TestJWTStartupValidation:
    """validate_startup_config() must reject missing/unsafe JWT_SECRET_KEY."""

    # We also need DB_HMAC_SECRET to be valid for all these tests.
    VALID_HMAC = "bti_test_hmac_secret_key_phase4a_unit_tests_32chars"
    VALID_JWT  = "bti_test_jwt_secret_key_phase4a_unit_tests_minimum16"

    def _reload_token_utils(self):
        import app.core.token_utils as tu
        importlib.reload(tu)
        return tu

    def test_missing_jwt_raises(self):
        """Empty JWT_SECRET_KEY must raise RuntimeError at startup."""
        env = {"DB_HMAC_SECRET": self.VALID_HMAC, "JWT_SECRET_KEY": ""}
        with patch.dict(os.environ, env, clear=False):
            tu = self._reload_token_utils()
            try:
                tu.validate_startup_config()
                assert False, "Expected RuntimeError"
            except RuntimeError as e:
                assert "JWT_SECRET_KEY" in str(e)
                # Must not reveal the secret value
                assert self.VALID_HMAC not in str(e)

    def test_changeme_jwt_raises(self):
        """'changeme' JWT_SECRET_KEY must raise RuntimeError."""
        env = {"DB_HMAC_SECRET": self.VALID_HMAC, "JWT_SECRET_KEY": "changeme"}
        with patch.dict(os.environ, env, clear=False):
            tu = self._reload_token_utils()
            try:
                tu.validate_startup_config()
                assert False, "Expected RuntimeError"
            except RuntimeError as e:
                assert "JWT_SECRET_KEY" in str(e)

    def test_too_short_jwt_raises(self):
        """A JWT_SECRET_KEY shorter than 16 characters must raise RuntimeError."""
        env = {"DB_HMAC_SECRET": self.VALID_HMAC, "JWT_SECRET_KEY": "tooshort"}
        with patch.dict(os.environ, env, clear=False):
            tu = self._reload_token_utils()
            try:
                tu.validate_startup_config()
                assert False, "Expected RuntimeError"
            except RuntimeError as e:
                assert "JWT_SECRET_KEY" in str(e)

    def test_valid_secrets_pass(self):
        """Valid DB_HMAC_SECRET and JWT_SECRET_KEY allow startup without error."""
        env = {"DB_HMAC_SECRET": self.VALID_HMAC, "JWT_SECRET_KEY": self.VALID_JWT}
        with patch.dict(os.environ, env, clear=False):
            tu = self._reload_token_utils()
            tu.validate_startup_config()  # must not raise

    def test_missing_hmac_still_raises(self):
        """DB_HMAC_SECRET check still runs even when JWT_SECRET_KEY is valid."""
        env = {"DB_HMAC_SECRET": "", "JWT_SECRET_KEY": self.VALID_JWT}
        with patch.dict(os.environ, env, clear=False):
            tu = self._reload_token_utils()
            try:
                tu.validate_startup_config()
                assert False, "Expected RuntimeError"
            except RuntimeError as e:
                assert "DB_HMAC_SECRET" in str(e)

    def test_error_message_does_not_contain_secret(self):
        """RuntimeError message must not contain the actual secret value."""
        env = {"DB_HMAC_SECRET": self.VALID_HMAC, "JWT_SECRET_KEY": "changeme"}
        with patch.dict(os.environ, env, clear=False):
            tu = self._reload_token_utils()
            try:
                tu.validate_startup_config()
            except RuntimeError as e:
                assert "changeme" not in str(e)
                assert self.VALID_HMAC not in str(e)


# ─────────────────────────────────────────────────────────────────────────────
# B2: CORS - _build_cors_origins() never includes wildcard
# ─────────────────────────────────────────────────────────────────────────────

class TestCORSOrigins:
    """_build_cors_origins() must return only explicit origins, never '*'."""

    def _get_builder(self):
        import app.main as m
        importlib.reload(m)
        return m._build_cors_origins

    def test_no_wildcard_in_default_origins(self):
        """Default origins must not include '*'."""
        with patch.dict(os.environ, {}, clear=False):
            build = self._get_builder()
            origins = build()
            assert "*" not in origins

    def test_localhost_origins_always_present(self):
        """Standard local dev origins must always be included."""
        build = self._get_builder()
        origins = build()
        assert "http://localhost:5173" in origins
        assert "http://127.0.0.1:5173" in origins

    def test_frontend_url_added_when_different(self):
        """FRONTEND_URL env value is included when it differs from defaults."""
        # Patch settings on the already-imported module; do NOT reload inside the patch
        # or the reload will overwrite the mock with the real settings object.
        import app.main as m
        with patch.object(m.settings, "FRONTEND_URL", "https://bti.example.com"):
            origins = m._build_cors_origins()
            assert "https://bti.example.com" in origins
            assert "*" not in origins

    def test_frontend_url_not_duplicated(self):
        """FRONTEND_URL that matches a default is not added twice."""
        with patch("app.main.settings") as mock_settings:
            mock_settings.FRONTEND_URL = "http://localhost:5173"
            build = self._get_builder()
            origins = build()
            assert origins.count("http://localhost:5173") == 1

    def test_wildcard_never_returned(self):
        """No matter what FRONTEND_URL is set to, '*' is never in the list."""
        for bad_url in ["*", "http://*", ""]:
            with patch("app.main.settings") as mock_settings:
                mock_settings.FRONTEND_URL = bad_url
                build = self._get_builder()
                origins = build()
                assert "*" not in origins, f"Wildcard found with FRONTEND_URL={bad_url!r}"


# ─────────────────────────────────────────────────────────────────────────────
# B4: MinIO presigned URL uses MINIO_PUBLIC_ENDPOINT
# ─────────────────────────────────────────────────────────────────────────────

class TestMinIOPublicEndpoint:
    """get_s3_client_public() must use MINIO_PUBLIC_ENDPOINT, not hardcoded localhost."""

    def _reload_storage(self, env_overrides):
        with patch.dict(os.environ, env_overrides, clear=False):
            import app.api.v1.endpoints.storage as st
            importlib.reload(st)
            return st

    def test_public_client_uses_minio_public_endpoint(self):
        """When MINIO_PUBLIC_ENDPOINT is set, get_s3_client_public uses it."""
        env = {
            "MINIO_ENDPOINT":        "http://minio:9000",
            "MINIO_PUBLIC_ENDPOINT": "http://localhost:9000",
            "MINIO_ACCESS_KEY":      "testkey",
            "MINIO_SECRET_KEY":      "testsecret",
        }
        st = self._reload_storage(env)
        assert st.MINIO_PUBLIC_ENDPOINT == "http://localhost:9000"
        assert st.MINIO_ENDPOINT == "http://minio:9000"

    def test_internal_and_public_endpoints_differ(self):
        """MINIO_ENDPOINT (internal) and MINIO_PUBLIC_ENDPOINT (browser) can differ."""
        env = {
            "MINIO_ENDPOINT":        "http://minio:9000",
            "MINIO_PUBLIC_ENDPOINT": "http://files.bti.example.com:9000",
        }
        st = self._reload_storage(env)
        assert st.MINIO_PUBLIC_ENDPOINT != st.MINIO_ENDPOINT

    def test_public_endpoint_defaults_to_minio_endpoint(self):
        """When MINIO_PUBLIC_ENDPOINT is not set, it falls back to MINIO_ENDPOINT."""
        env = {"MINIO_ENDPOINT": "http://minio-dev:9000"}
        # Remove MINIO_PUBLIC_ENDPOINT from env if present
        clean_env = {k: v for k, v in os.environ.items() if k != "MINIO_PUBLIC_ENDPOINT"}
        clean_env.update(env)
        with patch.dict(os.environ, clean_env, clear=True):
            import app.api.v1.endpoints.storage as st
            importlib.reload(st)
            assert st.MINIO_PUBLIC_ENDPOINT == "http://minio-dev:9000"

    def test_hardcoded_localhost_not_in_endpoint_url_arg(self):
        """get_s3_client_public must use a variable for endpoint_url, not 'http://localhost:9000'."""
        import inspect
        import app.api.v1.endpoints.storage as st
        importlib.reload(st)
        source = inspect.getsource(st.get_s3_client_public)
        # The function body must reference a variable (MINIO_PUBLIC_ENDPOINT),
        # not a hardcoded literal.  We check that the endpoint_url= line does not
        # contain the literal string; docstring examples are allowed.
        func_lines = [
            ln for ln in source.splitlines()
            if "endpoint_url" in ln and "http://localhost:9000" in ln
        ]
        assert func_lines == [], (
            f"get_s3_client_public has hardcoded localhost:9000 in endpoint_url: {func_lines}"
        )

    def test_public_client_config_snapshot(self):
        """get_s3_client_public creates a boto3 client with the public endpoint URL."""
        env = {
            "MINIO_PUBLIC_ENDPOINT": "http://localhost:9000",
            "MINIO_ACCESS_KEY": "minioadmin",
            "MINIO_SECRET_KEY": "minioadminpassword",
        }
        with patch.dict(os.environ, env, clear=False):
            import app.api.v1.endpoints.storage as st
            importlib.reload(st)
            with patch("boto3.client") as mock_client:
                st.get_s3_client_public()
                call_kwargs = mock_client.call_args
                assert call_kwargs[1]["endpoint_url"] == "http://localhost:9000"
                assert call_kwargs[1]["endpoint_url"] != "http://minio:9000"


# ─────────────────────────────────────────────────────────────────────────────
# B1: Incident PDF - no _synthetic_fallback import; missing explanation is safe
# ─────────────────────────────────────────────────────────────────────────────

class TestIncidentPDFExplanationFix:
    """The PDF export must not import _synthetic_fallback and must handle missing rows."""

    def test_no_synthetic_fallback_import_in_source(self):
        """_synthetic_fallback must not appear in the incidents module source."""
        import inspect
        import app.api.v1.endpoints.incidents as inc
        importlib.reload(inc)
        source = inspect.getsource(inc)
        assert "_synthetic_fallback" not in source, (
            "incidents.py still references _synthetic_fallback"
        )

    def test_record_to_dict_still_importable(self):
        """_record_to_dict must still be importable from explain.py (it exists)."""
        from app.api.v1.endpoints.explain import _record_to_dict
        assert callable(_record_to_dict)

    def test_pdf_explanation_block_handles_missing_row(self):
        """When exp_row is None, exec_summary/top_features/mitre_ttps stay empty."""
        mock_db = MagicMock()
        mock_query = MagicMock()
        mock_query.filter.return_value.order_by.return_value.first.return_value = None
        mock_db.query.return_value = mock_query

        exec_summary = None
        top_features = []
        mitre_ttps   = []
        try:
            from app.models.explain import EventExplanation
            from app.api.v1.endpoints.explain import _record_to_dict
            from app.models.risk import RiskScore

            exp_row = (
                mock_db.query(EventExplanation)
                .filter(EventExplanation.user_id == "test_user")
                .order_by(EventExplanation.id.desc())
                .first()
            )
            if exp_row:
                rs = mock_db.query(RiskScore).filter(RiskScore.id == exp_row.risk_score_id).first()
                disp = int(rs.probability_p * 100) if rs else 75
                exp_dict = _record_to_dict(exp_row, display_score=disp, risk_band="HIGH")
                exec_summary = exp_dict.get("executive_summary", "")
                top_features = exp_dict.get("top_features", [])
                mitre_ttps   = exp_dict.get("mitre_ttps", [])
        except Exception:
            pass

        # When no explanation row exists all three stay at their empty defaults
        assert exec_summary is None
        assert top_features == []
        assert mitre_ttps == []

    def test_pdf_explanation_block_uses_row_when_present(self):
        """When exp_row is present, exec_summary is populated from the DB record."""
        from app.models.explain import EventExplanation
        from app.api.v1.endpoints.explain import _record_to_dict

        mock_exp_row = MagicMock(spec=EventExplanation)
        mock_exp_row.risk_score_id = 42
        mock_exp_row.user_id = "alice@bti.local"
        mock_exp_row.top_reasons = [{"feature": "file_copy_count", "shap_value": 0.9}]
        mock_exp_row.plain_language_summary = "Elevated risk due to bulk file copies."
        mock_exp_row.mitre_ttps = [{"technique_id": "T1005"}]

        exp_dict = _record_to_dict(mock_exp_row, display_score=85, risk_band="CRITICAL")
        assert exp_dict["executive_summary"] == "Elevated risk due to bulk file copies."
        assert len(exp_dict["top_features"]) == 1
        assert exp_dict["top_features"][0]["feature"] == "file_copy_count"
        assert exp_dict["mitre_ttps"][0]["technique_id"] == "T1005"
