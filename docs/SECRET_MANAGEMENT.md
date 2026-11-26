# BTI Platform — Secret Management: DB_HMAC_SECRET

## Purpose

`DB_HMAC_SECRET` is the HMAC-SHA256 signing key used to hash agent tokens before they
are stored in the database. The validation path hashes every incoming token with this key
and compares the digest against the stored value. Without the correct key, no agent token
can be validated.

---

## Generating the secret

Use Python's `secrets` module to generate a cryptographically random value:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

This produces 64 hex characters (256 bits of entropy), well above the required minimum of
32 characters. Store the output immediately — it will not be shown again.

**Minimum length**: 32 characters. The application refuses to start if the secret is
shorter (checked at startup by `validate_startup_config()`).

---

## Where to store it

| Environment | Recommended storage |
|-------------|---------------------|
| Development | `.env` file (never committed — `.gitignore` covers it) |
| CI/CD | Pipeline secrets or encrypted environment variables |
| Production (VM/bare metal) | `/etc/systemd/system/bti.service` environment directive, or a secrets manager |
| Production (container) | Docker/Kubernetes secret injected as an environment variable at runtime |

**Never store the production value in:**
- Source code or `.env.example`
- Unencrypted config files committed to version control
- Application logs
- Error messages

---

## Multi-instance requirement

All backend instances that share the same `agent_tokens` database table **must use the
same `DB_HMAC_SECRET`**. If instances use different keys, tokens hashed by one instance
cannot be validated by another, causing intermittent 401 errors that are difficult to
diagnose.

---

## Rotation consequences

Changing `DB_HMAC_SECRET` **invalidates all existing agent tokens** because the stored
digests were produced with the old key and will no longer match newly computed digests.

Before rotating:
1. Plan a maintenance window; all agents will lose access until re-provisioned.
2. Set the new secret in the environment on **all** backend instances simultaneously.
3. Re-run migration 024 against the database with the new key to re-hash stored tokens.
4. Re-provision all agents (delete and re-issue tokens) or instruct agents to re-download
   their `agent-config.json`.

There is no zero-downtime rotation path in the current design.

---

## Recovery if the secret is lost

If `DB_HMAC_SECRET` is lost and no backup exists:
- All stored token digests become permanently unverifiable.
- The only recovery path is to revoke all tokens, generate a new secret, and re-provision
  every agent.

**Back up `DB_HMAC_SECRET` alongside your database backups.** A database backup without
the matching secret is not fully recoverable.

---

## Migration 024 coordination

Migration `024_hash_agent_tokens` reads `DB_HMAC_SECRET` from the environment and
converts every non-revoked plaintext token to an HMAC-SHA256 digest. The migration and
the new application code must use the **same secret**.

Deployment sequence:
1. Set `DB_HMAC_SECRET` in the environment on all instances.
2. Run `alembic upgrade head` to execute migration 024 against the database.
3. Deploy the new application code (which expects digests, not plaintext).

Do **not** deploy the new code before running the migration — agents will receive 401
errors for every request until migration 024 completes, because new code hashes the
incoming token and finds no matching digest in the still-plaintext database.

**Note on 401 recovery**: the PERF-03C delivery pipeline classifies authentication
failures as `delivery_unknown` (terminal, not retried). Agents do not automatically
re-queue events that failed with 401. Any events lost during the migration window must
be recovered manually.

---

## Verifying a migration

A 64-character token length alone **does not prove conversion**. Both the original
`secrets.token_hex(32)` plaintext and the HMAC-SHA256 digest are exactly 64 hex
characters. To verify that migration 024 ran correctly:

1. Keep a known plaintext token value from before the migration.
2. Compute its expected digest:
   ```python
   import hmac, hashlib, os
   secret = os.environ["DB_HMAC_SECRET"].encode()
   plaintext = "<known-token-value>"
   digest = hmac.new(secret, plaintext.encode(), hashlib.sha256).hexdigest()
   print(digest)
   ```
3. Confirm the database row stores the digest, not the plaintext.
4. Confirm that a real authentication request using the known plaintext token succeeds
   against the migrated test database.
