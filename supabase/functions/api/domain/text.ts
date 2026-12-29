/** 비교용 정규화. 띄어쓰기, 문장부호, 대소문자 차이는 무시한다. */
export const normalize = (text: string): string =>
  text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** 추측을 비교할 때만 쓴다. 전각 글자, 가타카나와 히라가나, 영어 관사와 복수형 s의 차이도 무시한다. */
export function answerKey(text: string): string {
  const words = text.normalize("NFKC").toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = words.filter((w) => !["a", "an", "the"].includes(w));
  return (kept.length ? kept : words).map((w) => w.replace(/^([a-z]{3,})(?<!s)s$/, "$1")).join("");
}

/** 다른 언어로 적은 답도 정답이면 맞힌 것이다. */
export const isCorrect = (guess: string, answers: string[]): boolean => {
  const key = answerKey(guess);
  return key !== "" && answers.some((answer) => answerKey(answer) === key);
};

/** 문장에 낱말이 들어 있는가. 영어는 scary 안의 car처럼 낱말의 일부인 것은 세지 않는다. */
export function mentions(sentence: string, word: string): boolean {
  const target = normalize(word);
  if (!target) return false;
  if (!/^[a-z0-9]+$/.test(target)) return normalize(sentence).includes(target);
  const words = (t: string) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  return ["", "s", "es"].some((end) => words(sentence).includes(`${words(word).trimEnd()}${end} `));
}

export const collapse = (text: string): string => text.trim().replace(/\s+/g, " ");
export const lengthOf = (text: string): number => [...text].length;
