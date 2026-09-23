"""014_asset_registry_and_users_fix

Revision ID: 014
Revises: 013
Create Date: 2026-09-24

Adds: asset_registry table (M1.1 Crown Jewel registry)
      suspended_at column on users
"""
from alembic import op
import sqlalchemy as sa

revision = '014'
down_revision = '013'
branch_labels = None
depends_on = None


def upgrade() -> None:
    from alembic import op as _op
    from sqlalchemy import inspect
    bind = _op.get_bind()
    inspector = inspect(bind)
    existing_tables = inspector.get_table_names()

    if 'asset_registry' not in existing_tables:
        op.create_table(
            'asset_registry',
            sa.Column('id', sa.Integer(), nullable=False),
            sa.Column('name', sa.String(), nullable=False),
            sa.Column('asset_type', sa.String(), nullable=False),
            sa.Column('tier', sa.Integer(), nullable=False, server_default='3'),
            sa.Column('d_score', sa.Float(), nullable=False, server_default='0.25'),
            sa.Column('owner', sa.String(), nullable=True),
            sa.Column('location', sa.String(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True),
                      server_default=sa.text('now()'), nullable=False),
            sa.PrimaryKeyConstraint('id'),
        )
        op.create_index('ix_asset_registry_id', 'asset_registry', ['id'])

    existing_cols = [c['name'] for c in inspector.get_columns('users')]
    if 'suspended_at' not in existing_cols:
        op.add_column('users',
            sa.Column('suspended_at', sa.DateTime(), nullable=True)
        )


def downgrade() -> None:
    op.drop_column('users', 'suspended_at')
    op.drop_index('ix_asset_registry_id', table_name='asset_registry')
    op.drop_table('asset_registry')
