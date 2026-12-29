/** 클라이언트에 그대로 보여줄 수 있는 규칙 위반. */
export class DomainError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

// 비가입 그룹의 존재를 드러내지 않도록 권한 없음도 같은 응답을 쓴다.
export const notFound = () => new DomainError(404, "NOT_FOUND", "찾을 수 없어요.");
export const conflict = (code: string, message: string) => new DomainError(409, code, message);
export const invalid = (message: string, code = "VALIDATION_ERROR") =>
  new DomainError(422, code, message);
