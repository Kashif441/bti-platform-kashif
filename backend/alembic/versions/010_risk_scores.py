"""
Migration 010: risk_scores table
"""
from alembic import op
import sqlalchemy as sa

revision      = "010"
down_revision = "c2f1b809d6ae"    # ← set to your actual 009 revision ID
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "risk_scores",
        sa.Column("id",               sa.Integer(), nullable=False),
        sa.Column("user_id",          sa.String(),  nullable=False),
        sa.Column("signal_a",         sa.Float(),   nullable=False),
        sa.Column("signal_b",         sa.Float(),   nullable=False),
        sa.Column("signal_c",         sa.Float(),   nullable=False),
        sa.Column("signal_d",         sa.Float(),   nullable=False),
        sa.Column("raw_score_r",      sa.Float(),   nullable=False),
        sa.Column("risk_band",        sa.String(),  nullable=False),
        sa.Column("context_snapshot", sa.JSON(),    nullable=True),
        sa.Column("computed_at",      sa.DateTime(),
                  server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_risk_scores_user_id",    "risk_scores", ["user_id"])
    op.create_index("ix_risk_scores_computed_at", "risk_scores", ["computed_at"])


def downgrade() -> None:
    op.drop_index("ix_risk_scores_computed_at", table_name="risk_scores")
    op.drop_index("ix_risk_scores_user_id",     table_name="risk_scores")
    op.drop_table("risk_scores")