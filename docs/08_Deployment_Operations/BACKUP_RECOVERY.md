# BTI Platform - Backup & Recovery

## Honest Current State

**There is no documented automated backup schedule anywhere in this repository.** This is a gap, flagged explicitly rather than assumed solved. The presence of a `bti_backup.sql` file at the outer project root (sibling to the `bti-platform/` repository) suggests at least one **manual** `pg_dump`-style backup has been taken during development, but nothing indicates this is scheduled, repeated, or verified-restorable on a cadence.

---

## 1. What Needs to Be Backed Up

| Asset | Where it lives | Why it matters | Backed up today? |
|---|---|---|---|
| PostgreSQL data | `bti_postgres` container volume | All application state: users, risk scores, alerts, incidents, audit logs, asset registry, baselines | Only evidenced manually (`bti_backup.sql`); no automated schedule documented |
| MinIO bucket contents | `bti_minio` container volume (`bti-backups` bucket by default) | File evidence vault contents (M9) - uploaded files, backup entries | Not documented |
| `DB_HMAC_SECRET` | Operator-managed secret (`.env` / secrets manager), **not** in the database | HMAC-SHA256 key used to validate stored agent token digests. Per `docs/SECRET_MANAGEMENT.md`: **"a database backup without the matching secret is not fully recoverable."** If this secret is lost, every agent token digest in a restored database becomes permanently unverifiable - there is no way to re-derive it. | Not documented - this is the single highest-consequence backup gap on the platform |
| `JWT_SECRET_KEY` | Operator-managed secret | Needed to continue validating existing session tokens after a restore; losing it simply invalidates all active sessions (lower consequence than losing `DB_HMAC_SECRET`, since users can just log in again) | Not documented |

### Why `DB_HMAC_SECRET` is the critical one

Migration `024_hash_agent_tokens` converts plaintext agent tokens to HMAC-SHA256 digests using `DB_HMAC_SECRET`. A database backup captures the digests, not the plaintext tokens (plaintext is shown to the operator only once, at provisioning time, and never stored). If a database is restored on a new host without also restoring the exact `DB_HMAC_SECRET` that produced those digests, **every Electron agent in the field becomes unable to authenticate**, and there is no recovery path other than revoking all tokens and re-provisioning every agent (`docs/SECRET_MANAGEMENT.md`, "Recovery if the secret is lost").

**Operational rule:** never store or back up a database snapshot without also backing up the current `DB_HMAC_SECRET` value, in a location tied to that snapshot (e.g., alongside it, versioned together).

---

## 2. Recovery Procedure (Manual - No Tooling Exists for This)

1. Restore the PostgreSQL volume/dump to a fresh `bti_postgres` container.
2. Set `DB_HMAC_SECRET` in the new environment to the **exact value** that was active when the backup was taken. Do not generate a new one.
3. Set `JWT_SECRET_KEY` (can be a new value - this only invalidates existing sessions, not agent tokens).
4. Restore the MinIO bucket contents (file-level copy of the MinIO data directory, or `mc mirror` if the MinIO client is available).
5. Run `alembic upgrade head` to ensure the restored schema is current.
6. Verify agent token validation works: pick one known device from before the backup, confirm its agent can still authenticate (`agent-config.json`'s stored token should validate against the restored, HMAC-digested `agent_tokens` row).
7. If `DB_HMAC_SECRET` was lost (not restorable), accept that all agent tokens are permanently invalid: revoke them, generate a new secret, and re-provision every Electron agent in the field (re-download `agent-config.json` per device).

There is no scripted or one-command version of this procedure today - it would need to be written if the platform moves beyond FYP demo use.

---

## 3. Recommended Future Work (Proposal Only - Not Implemented)

- A scheduled `pg_dump` job (e.g., a cron-triggered container, or an APScheduler job alongside the existing `bti_scheduler`) writing timestamped dumps to a location outside the Docker host.
- A scheduled MinIO bucket sync (`mc mirror`) to a secondary location.
- A documented, tested secret-backup procedure that keeps `DB_HMAC_SECRET` versioned alongside each database snapshot it corresponds to - e.g., a secrets manager with versioning, rather than a loose `.env` file.
- A periodic "restore drill" - actually restoring a backup to a scratch environment and confirming agent authentication still works - since an untested backup is not a verified backup.

---

*Last updated: 2026-12-03*
