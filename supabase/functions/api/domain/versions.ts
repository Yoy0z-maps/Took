// 제시어 하나는 개념 하나다. 한국어로 먼저 쓰고, 언어마다 자연스럽게 다시 쓴 것을 versions에 둔다.
import type { Language } from "../i18n.ts";

export interface Version {
  /** 이어 그리기에는 분류와 힌트가 없다. */
  category: string | null;
  keyword: string;
  /** 정답으로 인정할 다른 말 */
  aliases: string[];
  liar_hint: string | null;
  /** 검수하는 John에게 보여 줄 한국어 설명 */
  note: string;
}
/** null이면 그 언어로는 살릴 수 없는 개념이고, 키가 없으면 아직 쓰지 않은 것이다. */
export type Versions = Partial<Record<Language, Version | null>>;

/** 그 언어의 것이 없으면 영어, 영어도 없으면 한국어로 보여 준다. 번체는 간체가 영어보다 가깝다. */
export function inLanguage<T extends object>(
  base: T,
  versions: Versions,
  language: Language,
): T {
  const near = language === "zh-Hant" ? versions["zh-Hans"] : null;
  const version = language === "ko" ? null : versions[language] ?? near ?? versions.en;
  if (!version) return base;
  return Object.fromEntries(
    Object.entries(base).map(([k, v]) => [k, version[k as keyof Version] ?? v]),
  ) as T;
}

/** 어느 언어로 적어도 인정할 답. */
export const answersOf = (keyword: string, aliases: string[], versions: Versions): string[] => [
  keyword,
  ...aliases,
  ...Object.values(versions).flatMap((v) => v ? [v.keyword, ...v.aliases] : []),
];

/** 이 사람이 볼 릴레이의 제시어. */
export const promptOf = (
  round: { prompt_text: string; versions: Versions },
  language: Language,
): string => inLanguage({ keyword: round.prompt_text }, round.versions, language).keyword;
