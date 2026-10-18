"""016 - security improvements: it_head role, account status, invite tokens,
TOTP, security questions, heartbeat, login lockout

Revision ID: 016_security_improvements
Revises: 015_recovery_requests
Create Date: 2026-10-10
"""
from alembic import op
import sqlalchemy as sa

revision = '016_security_improvements'
down_revision = '015_recovery_requests'
branch_labels = None
depends_on = None


def upgrade():
    # PostgreSQL: ALTER TYPE ADD VALUE cannot run inside a transaction block.
    # Manually COMMIT the current transaction, run enum DDL, then BEGIN again.
    op.execute(sa.text("COMMIT"))
    op.execute(sa.text("ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'it_head'"))
    op.execute(sa.text("""
        DO $$ BEGIN
            CREATE TYPE accountstatus AS ENUM (
                'pending_invite', 'pending_approval', 'active',
                'suspended', 'under_review', 'suspicious'
            );
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
    """))
    op.execute(sa.text("BEGIN"))

    # ── 3. Add new columns to users table ───────────────────────────────────
    op.add_column('users', sa.Column(
        'account_status',
        sa.Enum('pending_invite', 'pending_approval', 'active',
                'suspended', 'under_review', 'suspicious',
                name='accountstatus'),
        nullable=False,
        server_default='active',
    ))

    op.add_column('users', sa.Column('invite_token',        sa.String(128), nullable=True))
    op.add_column('users', sa.Column('invite_token_expiry', sa.DateTime(),   nullable=True))

    op.add_column('users', sa.Column('totp_secret',  sa.String(64),  nullable=True))
    op.add_column('users', sa.Column('totp_enabled', sa.Boolean(),   nullable=False, server_default='false'))

    op.add_column('users', sa.Column('security_question_1',    sa.String(256), nullable=True))
    op.add_column('users', sa.Column('security_answer_hash_1', sa.String(128), nullable=True))
    op.add_column('users', sa.Column('security_question_2',    sa.String(256), nullable=True))
    op.add_column('users', sa.Column('security_answer_hash_2', sa.String(128), nullable=True))
    op.add_column('users', sa.Column('security_question_3',    sa.String(256), nullable=True))
    op.add_column('users', sa.Column('security_answer_hash_3', sa.String(128), nullable=True))
    op.add_column('users', sa.Column('security_questions_set', sa.Boolean(), nullable=False, server_default='false'))

    op.add_column('users', sa.Column('last_heartbeat',    sa.DateTime(), nullable=True))
    op.add_column('users', sa.Column('login_fail_count',  sa.Integer(), nullable=False, server_default='0'))
    op.add_column('users', sa.Column('login_locked_until', sa.DateTime(), nullable=True))

    # ── 4. Create index on invite_token ──────────────────────────────────────
    op.create_index('ix_users_invite_token', 'users', ['invite_token'], unique=False)

    # ── 5. Set existing active users to account_status = 'active' ───────────
    op.execute("UPDATE users SET account_status = 'active' WHERE hashed_password IS NOT NULL")

    # ── 6. Migrate hod → it_head (enum value now committed, safe to use) ─────
    op.execute("UPDATE users SET role = 'it_head' WHERE role = 'hod'")


def downgrade():
    op.drop_index('ix_users_invite_token', table_name='users')
    for col in [
        'account_status', 'invite_token', 'invite_token_expiry',
        'totp_secret', 'totp_enabled',
        'security_question_1', 'security_answer_hash_1',
        'security_question_2', 'security_answer_hash_2',
        'security_question_3', 'security_answer_hash_3',
        'security_questions_set',
        'last_heartbeat', 'login_fail_count', 'login_locked_until',
    ]:
        op.drop_column('users', col)
