"""Remove hod value from userrole enum

Revision ID: 018_remove_hod_from_enum
Revises: 017_merge_heads
Create Date: 2026-10-11
"""
from alembic import op
import sqlalchemy as sa

revision = '018_remove_hod_from_enum'
down_revision = '017_merge_heads'
branch_labels = None
depends_on = None


def upgrade():
    # PostgreSQL cannot DROP a value from an enum directly.
    # Strategy: create new enum without 'hod', migrate column, drop old, rename new.

    op.execute(sa.text("COMMIT"))  # must run outside transaction for type changes

    op.execute(sa.text("""
        CREATE TYPE userrole_new AS ENUM (
            'analyst', 'manager', 'team_lead', 'it_head', 'admin', 'employee'
        )
    """))

    op.execute(sa.text("""
        ALTER TABLE users
            ALTER COLUMN role TYPE userrole_new
            USING role::text::userrole_new
    """))

    op.execute(sa.text("DROP TYPE userrole"))
    op.execute(sa.text("ALTER TYPE userrole_new RENAME TO userrole"))

    op.execute(sa.text("BEGIN"))


def downgrade():
    op.execute(sa.text("COMMIT"))

    op.execute(sa.text("""
        CREATE TYPE userrole_new AS ENUM (
            'analyst', 'manager', 'team_lead', 'hod', 'it_head', 'admin', 'employee'
        )
    """))

    op.execute(sa.text("""
        ALTER TABLE users
            ALTER COLUMN role TYPE userrole_new
            USING role::text::userrole_new
    """))

    op.execute(sa.text("DROP TYPE userrole"))
    op.execute(sa.text("ALTER TYPE userrole_new RENAME TO userrole"))

    op.execute(sa.text("BEGIN"))
