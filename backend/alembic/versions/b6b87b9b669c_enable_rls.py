"""enable rls

Revision ID: b6b87b9b669c
Revises: d36d35e6b352
Create Date: 2026-12-28 23:58:10.903421

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b6b87b9b669c"
down_revision: str | Sequence[str] | None = "d36d35e6b352"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# Supabase는 public 테이블을 공개 키로 접근할 수 있는 API로 노출한다. 정책 없이 RLS를 켜서
# 모두 막고, 테이블 소유자로 접속하는 서버만 읽고 쓰게 한다.
TABLES = (
    "profiles",
    "groups",
    "group_members",
    "prompts",
    "rounds",
    "turns",
    "submissions",
    "nudges",
    "notification_outbox",
    "alembic_version",
)


def upgrade() -> None:
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
