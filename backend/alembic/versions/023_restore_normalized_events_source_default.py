"""Restore normalized_events.source server default

The original migration (f5da11df71a6, revision 004) creates
normalized_events.source as VARCHAR(50) NOT NULL but omits a server default.
The live database has DEFAULT 'SYSTEM' applied manually. Without this
migration, fresh deployments fail on every ORM INSERT because the
NormalizedEvent SQLAlchemy model does not map the source column, so
PostgreSQL receives no value for a NOT NULL column with no default.

Upgrade: metadata-only ALTER - zero table rewrite, zero row modification,
zero downtime. Safe to run against the live database.

Downgrade: removes the default. Do NOT run downgrade against the live
database while the application is active - subsequent ORM INSERTs will
fail with a not-null constraint violation.

Revision ID: 023
Revises: 022
Create Date: 2026-11-18
"""
from alembic import op
from sqlalchemy import text

revision = '023'
down_revision = '022'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(text("""
        ALTER TABLE normalized_events
            ALTER COLUMN source SET DEFAULT 'SYSTEM'
    """))


def downgrade() -> None:
    op.execute(text("""
        ALTER TABLE normalized_events
            ALTER COLUMN source DROP DEFAULT
    """))
