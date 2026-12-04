# BTI Platform - API Error Handling Conventions

## 1. Standard Error Shape

FastAPI's default error envelope is used throughout the API:

```json
{
  "detail": "Error message string"
}
```

For validation errors (HTTP 422), FastAPI/Pydantic produce a structured
`detail` array instead of a plain string:

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "password"],
      "msg": "String should have at least 8 characters",
      "input": "abc",
      "ctx": {"min_length": 8}
    }
  ]
}
```

Each item identifies the failing field (`loc`), the validation rule that
failed (`type`/`ctx`), and a human-readable message (`msg`). Clients should
not pattern-match on `msg` text - use `loc` and `type` for programmatic
handling.

---

## 2. HTTP Status Codes - Meaning in This API

| Code | Meaning here |
|------|--------------|
| `200` | Success (sync read/update) |
| `201` | Resource created (e.g. asset registered, connector added) |
| `202` | Accepted - request queued for async processing (e.g. `POST /ingestion/events` returns `{status: "queued", event_id}` and the ML pipeline runs later in `bti_worker`) |
| `400` | Bad request - malformed input that isn't a Pydantic schema violation |
| `401` | Unauthorized - missing, invalid, or expired JWT; or an agent-token request with no/invalid token |
| `403` | Forbidden - valid credentials, but role or account_status disallows the action (e.g. employee calling `/incidents`, or a `suspended` account attempting login) |
| `404` | Not found |
| `422` | Unprocessable Entity - Pydantic request-body validation failure (see schema example above) |
| `500` | Internal Server Error - unhandled exception; in a correctly behaving API this should never be the deliberate response for an expected error condition |

**Rule of thumb for this codebase:** `400`/`422` mean "your request was bad,"
`401`/`403` mean "you're not allowed," `404` means "that doesn't exist," and
`500` means "something broke on the server that should have been handled
explicitly instead."

---

## 3. Known Cases Where Error Handling Is Currently Broken

These are tracked in full in `docs/KNOWN_ISSUES.md`; summarized here because
they are specifically error-handling defects, not feature gaps.

### 3.1 B1 - Incident PDF export crashes instead of failing gracefully

`POST /incidents/{id}/export` raises an unhandled `ImportError` because
`_synthetic_fallback` is imported but does not exist in
`backend/app/api/v1/endpoints/incidents.py` (~line 443). Every call currently
returns a bare `500` with no structured `detail` explaining the real cause.
**Correct behavior once fixed:** either succeed with the PDF, or fail with a
clear `4xx`/`5xx` and a `detail` message - never an unhandled `ImportError`.

### 3.2 B5 - Risk endpoint fails silently by fabricating data

`GET /risk/scores` (and `/risk/scores/{user_id}`) can return
`is_synthetic: true` with fabricated risk values **instead of** an error when
real scores are unavailable. This is the inverse of a normal error-handling
bug: rather than surfacing a `404`/`503`-style condition, the API returns
`200 OK` with data that looks real but isn't. Any client (including the
frontend dashboard) that does not explicitly check `is_synthetic` will present
fabricated risk data to an analyst as if it were genuine. **Correct behavior
once fixed:** return a clear non-200 response (or at minimum a prominent,
impossible-to-miss flag) when synthetic fallback data is served - silence is
the defect, not the fallback itself.

### 3.3 B4 - Wrong data returned without an error

`GET /storage/download/{key}` returns a presigned URL containing
`localhost:9000` regardless of deployment environment. This is not an HTTP
error at all - the call succeeds with `200 OK` - but the returned URL is
unusable outside local dev. Clients have no way to detect this from the
response; it only becomes visible when the browser fails to reach the URL.

---

## 4. Guidance for New Endpoints

When adding new endpoints to this API:
- Never let an internal exception (`ImportError`, `AttributeError`, etc.)
  propagate to the client as a bare `500` - catch it and return a `detail`
  message, or fix the underlying bug (see §3.1 for the cautionary example).
- Never substitute fabricated/synthetic data for a real result without an
  explicit, machine-checkable signal in the response (see §3.2).
- Use `422` (via Pydantic field constraints) rather than hand-rolled `400`
  checks wherever the failure is a schema violation - this keeps error shapes
  consistent across the API.

---

*Last updated: 2026-12-03*
