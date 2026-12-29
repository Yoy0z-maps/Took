class DomainError(Exception):
    """클라이언트에 그대로 보여줄 수 있는 규칙 위반."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def not_found() -> DomainError:
    # 비가입 그룹의 존재를 드러내지 않도록 권한 없음도 같은 응답을 쓴다.
    return DomainError(404, "NOT_FOUND", "찾을 수 없어요.")


def conflict(code: str, message: str) -> DomainError:
    return DomainError(409, code, message)


def invalid(message: str, code: str = "VALIDATION_ERROR") -> DomainError:
    return DomainError(422, code, message)
