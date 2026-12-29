import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    MetaData,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy import Enum as SqlEnum
from sqlalchemy import text as sql
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.domain.enums import Content, Difficulty, PromptStatus, Role, RoundStatus, TurnStatus


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_N_name)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map = {
        datetime: DateTime(timezone=True),
        dict[str, Any]: JSONB,
        list[str]: JSONB,
        **{
            # 읽을 때 문자열이 아니라 enum 멤버로 돌아오게 한다. DB에는 VARCHAR로 저장된다.
            e: SqlEnum(e, native_enum=False, length=16)
            for e in (Content, Difficulty, PromptStatus, Role, RoundStatus, TurnStatus)
        },
    }


class Profile(Base):
    __tablename__ = "profiles"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # Supabase Auth 사용자 ID
    nickname: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Group(Base):
    __tablename__ = "groups"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(30))
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id"))
    join_code: Mapped[str] = mapped_column(String(12), unique=True)
    # 다음에 열 제시어 번호. 라운드가 완성될 때만 1 증가한다.
    next_prompt_seq: Mapped[int]
    # 다음 라운드를 열 시각. 진행 중이거나 인원이 부족하면 NULL.
    next_open_at: Mapped[datetime | None] = mapped_column(index=True)
    created_at: Mapped[datetime]


class GroupMember(Base):
    __tablename__ = "group_members"
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.id"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("profiles.id"), primary_key=True, index=True
    )
    joined_at: Mapped[datetime]
    left_at: Mapped[datetime | None]


class Prompt(Base):
    __tablename__ = "prompts"
    __table_args__ = (
        CheckConstraint("(status = 'PUBLISHED') = (seq IS NOT NULL)", name="seq_iff_published"),
    )
    id: Mapped[int] = mapped_column(Identity(), primary_key=True)
    # 배포할 때 부여되는 공개 순번. 모든 그룹이 이 순서대로 진행한다.
    seq: Mapped[int | None] = mapped_column(unique=True)
    text: Mapped[str] = mapped_column(String(40))
    normalized: Mapped[str] = mapped_column(String(40), unique=True)
    difficulty: Mapped[Difficulty]
    aliases: Mapped[list[str]] = mapped_column(server_default=sql("'[]'::jsonb"))
    status: Mapped[PromptStatus]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Round(Base):
    __tablename__ = "rounds"
    __table_args__ = (
        Index(
            "uq_rounds_one_open_per_group",
            "group_id",
            unique=True,
            postgresql_where=sql("status = 'IN_PROGRESS'"),
        ),
        Index(
            "uq_rounds_prompt_once_per_group",
            "group_id",
            "prompt_seq",
            unique=True,
            postgresql_where=sql("status <> 'CANCELLED'"),
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.id"))
    prompt_seq: Mapped[int]
    prompt_text: Mapped[str] = mapped_column(
        String(40)
    )  # 이후 제시어 수정이 기록을 바꾸지 않게 복사
    aliases: Mapped[list[str]]
    status: Mapped[RoundStatus]
    opened_at: Mapped[datetime]
    closed_at: Mapped[datetime | None]
    guessed_correctly: Mapped[bool | None]


class Turn(Base):
    __tablename__ = "turns"
    __table_args__ = (
        UniqueConstraint("round_id", "position"),
        UniqueConstraint("round_id", "user_id"),
        Index(
            "uq_turns_one_active_per_round",
            "round_id",
            unique=True,
            postgresql_where=sql("status = 'ACTIVE'"),
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    round_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("rounds.id"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id"), index=True)
    position: Mapped[int]
    role: Mapped[Role]
    status: Mapped[TurnStatus]
    # 활성화될 때 고정되는 입력. input_turn_id가 NULL이면 제시어를 본다.
    input_kind: Mapped[Content | None]
    input_turn_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("turns.id"))
    activated_at: Mapped[datetime | None]
    submitted_at: Mapped[datetime | None]


class Submission(Base):
    __tablename__ = "submissions"
    __table_args__ = (
        CheckConstraint(
            "(kind = 'TEXT' AND body IS NOT NULL AND image_key IS NULL)"
            " OR (kind = 'DRAWING' AND body IS NULL AND image_key IS NOT NULL)",
            name="body_or_image",
        ),
    )
    turn_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("turns.id"), primary_key=True)
    kind: Mapped[Content]
    body: Mapped[str | None] = mapped_column(Text)
    image_key: Mapped[str | None] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64))
    idempotency_key: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime]


class Nudge(Base):
    __tablename__ = "nudges"
    __table_args__ = (Index("ix_nudges_turn_sender", "turn_id", "sender_id", "created_at"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    turn_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("turns.id"))
    sender_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id"))
    created_at: Mapped[datetime]


class Outbox(Base):
    """보낼 푸시. 게임 진행과 같은 트랜잭션에서 쌓고, 발송은 별도 작업자가 한다."""

    __tablename__ = "notification_outbox"
    id: Mapped[int] = mapped_column(Identity(), primary_key=True)
    event_key: Mapped[str] = mapped_column(String(120), unique=True)
    kind: Mapped[str] = mapped_column(String(24))
    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id"))
    payload: Mapped[dict[str, Any]]
    status: Mapped[str] = mapped_column(String(16), server_default="PENDING", index=True)
    created_at: Mapped[datetime]
