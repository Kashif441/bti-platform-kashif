"""
Migration 012: analyst_feedback table
"""
from alembic import op
import sqlalchemy as sa

revision      = "012"
down_revision = "011"
branch_labels = None
depends_on    = None


def upgrade() -> None:
    op.create_table(
        "analyst_feedback",
        sa.Column("id",               sa.Integer(), nullable=False),
        sa.Column("anomaly_score_id", sa.Integer(), nullable=False),
        sa.Column("user_id",          sa.String(),  nullable=False),
        sa.Column("verdict",          sa.String(),  nullable=False),
        sa.Column("analyst_id",       sa.String(),  nullable=False),
        sa.Column("notes",            sa.String(),  nullable=True),
        sa.Column("created_at",       sa.DateTime(), server_default=sa.text("NOW()"), nullable=False),
        sa.PrimaryKeyConstraint("id")
    )
    op.create_index("ix_analyst_feedback_anomaly_score_id", "analyst_feedback", ["anomaly_score_id"])
    op.create_index("ix_analyst_feedback_user_id",          "analyst_feedback", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_analyst_feedback_user_id",          table_name="analyst_feedback")
    op.drop_index("ix_analyst_feedback_anomaly_score_id", table_name="analyst_feedback")
    op.drop_table("analyst_feedback")
