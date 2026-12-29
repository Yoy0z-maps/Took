/** 비교용 정규화. 띄어쓰기, 문장부호, 대소문자 차이는 무시한다. */
export const normalize = (text: string): string =>
  text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export const isCorrect = (guess: string, prompt: string, aliases: string[]): boolean =>
  [prompt, ...aliases].some((answer) => normalize(answer) === normalize(guess));

export const reveals = (hint: string, prompt: string): boolean =>
  normalize(hint).includes(normalize(prompt));

export const collapse = (text: string): string => text.trim().replace(/\s+/g, " ");
export const lengthOf = (text: string): number => [...text].length;
