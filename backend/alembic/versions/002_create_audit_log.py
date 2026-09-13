# backend/alembic/versions/002_create_audit_log.py
"""002 create audit_log

Revision ID: 002
Revises: 001
Create Date: 2026-09-12
"""

from alembic import op
import sqlalchemy as sa

revision = '002'
down_revision = '95d169ab855b'
branch_labels = None
depends_on = None

def upgrade():
    op.create_table(
        'audit_log',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('actor', sa.String(), nullable=False),
        sa.Column('action', sa.String(), nullable=False),
        sa.Column('entity_type', sa.String(), nullable=False),
        sa.Column('entity_id', sa.Integer(), nullable=True),
        sa.Column('detail', sa.JSON(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_audit_log_id', 'audit_log', ['id'])

    # CRITICAL: Revoke UPDATE and DELETE from the application role
    # This makes audit_log truly immutable at the database level
    op.execute("DO $$ BEGIN "
               "  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'bti_app') THEN "
               "    REVOKE UPDATE, DELETE ON audit_log FROM bti_app; "
               "  END IF; "
               "END $$;")

def downgrade():
    op.drop_index('ix_audit_log_id', table_name='audit_log')
    op.drop_table('audit_log')
