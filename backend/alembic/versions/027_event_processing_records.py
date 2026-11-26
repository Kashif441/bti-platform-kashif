"""027 — event_processing_records for Phase 3 consumer idempotency (IDEM-01 Phase 3)

Revision ID: 027
Revises: 026
Create Date: 2026-11-23

Creates the event_processing_records (EPR) table that provides at-least-once
delivery with deduplication for the RabbitMQ pipeline consumer.

Lock order enforced at runtime: EPR row lock (SELECT FOR UPDATE) must always
be acquired before pg_advisory_xact_lock(7_420_001) to prevent deadlocks with
audit chain writers.

claim_token (UUID string) is set by _claim_epr on every successful claim.
_complete_epr and _fail_epr verify the token before writing, so stale workers
cannot complete or fail a newer worker's claim.

Do not apply to the live bti database without backup verification.
"""
from alembic import op
import sqlalchemy as sa

revision = "027"
down_revision = "026"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "event_processing_records",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("event_id", sa.String(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="claimed"),
        sa.Column("worker_id", sa.String(100), nullable=True),
        sa.Column("claim_token", sa.String(36), nullable=True),
        sa.Column("claimed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("error", sa.Text(), nullable=True),
        # F1 fix: recovery dispatch lease — set by scheduler BEFORE publishing to RabbitMQ.
        # Scheduler excludes rows with an active lease (recovery_lease_expires_at > now).
        # Prevents repeated re-dispatch of the same event across consecutive scheduler runs.
        # NULL means never dispatched. Expires after _EPR_DISPATCH_LEASE_SECONDS (120s).
        sa.Column("recovery_lease_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        # Single unique enforcement for event_id — the constraint creates its own index;
        # a separate op.create_index with unique=True would be redundant (D5 fix).
        sa.UniqueConstraint("event_id", name="uq_epr_event_id"),
    )
    # Non-unique supporting indexes for scheduler and lease-expiry queries
    op.create_index("ix_epr_status", "event_processing_records", ["status"])
    op.create_index("ix_epr_lease_expires_at", "event_processing_records", ["lease_expires_at"])
    op.create_index("ix_epr_recovery_lease_expires_at", "event_processing_records", ["recovery_lease_expires_at"])


def downgrade():
    op.drop_index("ix_epr_recovery_lease_expires_at", table_name="event_processing_records")
    op.drop_index("ix_epr_lease_expires_at", table_name="event_processing_records")
    op.drop_index("ix_epr_status", table_name="event_processing_records")
    op.drop_table("event_processing_records")
