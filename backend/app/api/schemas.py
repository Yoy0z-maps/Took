import uuid
from datetime import datetime

from pydantic import BaseModel

from app.domain.enums import Content, Role, RoundStatus, TurnStatus
from app.services.viewing import WidgetState


class ProfileIn(BaseModel):
    nickname: str


class GroupIn(BaseModel):
    name: str


class JoinIn(BaseModel):
    code: str


class TextIn(BaseModel):
    text: str


class MemberOut(BaseModel):
    user_id: uuid.UUID
    nickname: str


class GroupOut(BaseModel):
    id: uuid.UUID
    name: str
    owner_id: uuid.UUID
    join_code: str
    current_prompt_seq: int
    next_open_at: datetime | None
    members: list[MemberOut]


class StepOut(BaseModel):
    position: int
    user_id: uuid.UUID
    nickname: str
    status: TurnStatus


class MyTurnOut(BaseModel):
    turn_id: uuid.UUID
    role: Role
    status: TurnStatus


class CurrentRoundOut(BaseModel):
    """제시어, 입력물, 다른 사람의 역할은 담지 않는다."""

    round_id: uuid.UUID
    prompt_seq: int
    opened_at: datetime
    steps: list[StepOut]
    my_turn: MyTurnOut | None
    nudge_available_at: datetime | None  # 내가 지금 차례인 사람을 찌를 수 있는 시각


class TurnInputOut(BaseModel):
    role: Role
    kind: Content
    text: str | None
    drawing_url: str | None


class SubmitOut(BaseModel):
    round_id: uuid.UUID
    round_status: RoundStatus


class NudgeOut(BaseModel):
    next_available_at: datetime


class RoundSummaryOut(BaseModel):
    round_id: uuid.UUID
    prompt_seq: int
    prompt: str
    guessed_correctly: bool
    closed_at: datetime


class ResultStepOut(BaseModel):
    nickname: str
    role: Role
    text: str | None
    drawing_url: str | None


class ResultOut(RoundSummaryOut):
    steps: list[ResultStepOut]


class WidgetOut(BaseModel):
    state: WidgetState
    group_id: uuid.UUID
    group_name: str
    text: str | None
    drawing_url: str | None
    blurred: bool
    drawing_by: str | None
    active_nickname: str | None
    nudge_available_at: datetime | None
    next_open_at: datetime | None
