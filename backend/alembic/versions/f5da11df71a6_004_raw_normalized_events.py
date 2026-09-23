"""004_raw_normalized_events

Revision ID: f5da11df71a6
Revises: 002
Create Date: 2026-09-14 18:50:43.305874

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = 'f5da11df71a6'
down_revision = '002'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('raw_events',
        sa.Column('id',         sa.Integer(),     nullable=False, primary_key=True),
        sa.Column('source',     sa.String(50),    nullable=False),
        sa.Column('user_id',    sa.String(100),   nullable=True),
        sa.Column('event_type', sa.String(100),   nullable=True),
        sa.Column('timestamp',  sa.DateTime(),    nullable=False),
        sa.Column('payload',    postgresql.JSONB(), nullable=True),
        sa.Column('created_at', sa.DateTime(),    server_default=sa.func.now()),
    )
    op.create_table('normalized_events',
        sa.Column('id',           sa.Integer(),     nullable=False, primary_key=True),
        sa.Column('source',       sa.String(50),    nullable=False),
        sa.Column('user_id',      sa.String(100),   nullable=True),
        sa.Column('event_type',   sa.String(100),   nullable=True),
        sa.Column('timestamp',    sa.DateTime(),    nullable=False),
        sa.Column('ip_address',   sa.String(50),    nullable=True),
        sa.Column('asset_id',     sa.String(100),   nullable=True),
        sa.Column('detail',       postgresql.JSONB(), nullable=True),
        sa.Column('risk_hint',    sa.Float(),       nullable=True),
        sa.Column('created_at',   sa.DateTime(),    server_default=sa.func.now()),
    )


def downgrade():
    op.drop_table('normalized_events')
    op.drop_table('raw_events')
