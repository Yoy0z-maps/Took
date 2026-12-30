// 올리기 전에 거른다. 글은 금칙어로 확인한다.
import { hasBadWords } from "../domain/badWords.ts";
import { invalid } from "../errors.ts";
import { ERRORS } from "../i18n.ts";

export function requireCleanText(text: string) {
  if (hasBadWords(text)) throw invalid(ERRORS.BLOCKED_TEXT, "BLOCKED_TEXT");
}
