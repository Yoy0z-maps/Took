import { ERRORS, type Texts } from "./i18n.ts";

/** 클라이언트에 그대로 보여줄 수 있는 규칙 위반. 어느 언어로 보여 줄지는 app.ts가 정한다. */
export class DomainError extends Error {
  constructor(readonly status: number, readonly code: string, readonly texts: Texts) {
    super(texts.ko);
  }
}

// 비가입 그룹의 존재를 드러내지 않도록 권한 없음도 같은 응답을 쓴다.
export const notFound = () => new DomainError(404, "NOT_FOUND", ERRORS.NOT_FOUND);
export const conflict = (code: string, texts: Texts) => new DomainError(409, code, texts);
export const invalid = (texts: Texts, code = "VALIDATION_ERROR") =>
  new DomainError(422, code, texts);
