"""020 agent tokens

Revision ID: 020
Revises: 019
Create Date: 2026-10-19
"""
from alembic import op
import sqlalchemy as sa

revision = '020'
down_revision = '019_nullable_hashed_password'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'agent_tokens',
        sa.Column('id',         sa.Integer(),     primary_key=True),
        sa.Column('user_id',    sa.String(),      nullable=False, index=True),
        sa.Column('token',      sa.String(64),    nullable=False, unique=True, index=True),
        sa.Column('issued_at',  sa.DateTime(),    nullable=False),
        sa.Column('expires_at', sa.DateTime(),    nullable=False),
        sa.Column('is_revoked', sa.Boolean(),     nullable=False, server_default='false'),
        sa.Column('label',      sa.String(128),   nullable=True),
    )


def downgrade():
    op.drop_table('agent_tokens')
