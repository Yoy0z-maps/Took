from enum import StrEnum


class Role(StrEnum):
    HINT = "HINT"  # 글을 보고 다른 표현의 글로
    DRAW = "DRAW"  # 글 또는 그림을 보고 그림으로
    DESCRIBE = "DESCRIBE"  # 그림을 보고 글로
    GUESS = "GUESS"  # 마지막 그림을 보고 제시어 추측


class Content(StrEnum):
    PROMPT = "PROMPT"
    TEXT = "TEXT"
    DRAWING = "DRAWING"


class RoundStatus(StrEnum):
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class TurnStatus(StrEnum):
    WAITING = "WAITING"
    ACTIVE = "ACTIVE"
    SUBMITTED = "SUBMITTED"
    REMOVED = "REMOVED"


class PromptStatus(StrEnum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    PUBLISHED = "PUBLISHED"


class Difficulty(StrEnum):
    EASY = "EASY"  # 단일 명사
    NORMAL = "NORMAL"  # 형용사 + 명사


def output_of(role: Role) -> Content:
    return Content.DRAWING if role is Role.DRAW else Content.TEXT
