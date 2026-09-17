"""
Migration 011: event_explanations table
"""
from alembic import op
import sqlalchemy as sa

revision      = "011"
down_revision = "010"    # points directly to Day 6 migration 010
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "event_explanations",
        sa.Column("id",                     sa.Integer(), nullable=False),
        sa.Column("risk_score_id",          sa.Integer(), nullable=False),
        sa.Column("user_id",                sa.String(),  nullable=False),
        sa.Column("plain_language_summary", sa.String(),  nullable=False),
        sa.Column("top_reasons",            sa.JSON(),    nullable=False),
        sa.Column("mitre_ttps",             sa.JSON(),    nullable=False),
        sa.Column("created_at",             sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("risk_score_id")
    )
    op.create_index("ix_event_explanations_user_id",       "event_explanations", ["user_id"])
    op.create_index("ix_event_explanations_risk_score_id", "event_explanations", ["risk_score_id"])


def downgrade() -> None:
    op.drop_index("ix_event_explanations_risk_score_id", table_name="event_explanations")
    op.drop_index("ix_event_explanations_user_id",       table_name="event_explanations")
    op.drop_table("event_explanations")