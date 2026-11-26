"""Remove manager and team_lead values from userrole enum

Revision ID: 021_remove_manager_teamlead_roles
Revises: 020_agent_tokens
Create Date: 2026-11-16
"""
from alembic import op
import sqlalchemy as sa

revision = '021'
down_revision = '020'
branch_labels = None
depends_on = None


def upgrade():
    # Reassign any existing users with removed roles before altering the enum.
    # Cast to text so the WHERE predicate is safe even on databases where these
    # enum values were already removed by an earlier migration in the chain.
    op.execute(sa.text("UPDATE users SET role = 'it_head' WHERE role::text = 'manager'"))
    op.execute(sa.text("UPDATE users SET role = 'analyst'  WHERE role::text = 'team_lead'"))

    # PostgreSQL cannot DROP enum values directly.
    # Strategy: create new enum without the removed values, migrate column, drop old, rename new.
    op.execute(sa.text("COMMIT"))

    op.execute(sa.text("""
        CREATE TYPE userrole_new AS ENUM (
            'employee', 'analyst', 'it_head', 'admin'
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
            'employee', 'analyst', 'manager', 'team_lead', 'it_head', 'admin'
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
