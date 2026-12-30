const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 헷갈리는 0/O, 1/I/L 제외

export function generateCode(length = 6): string {
  let code = "";
  while (code.length < length) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    if (byte < 248) code += ALPHABET[byte % ALPHABET.length]; // 248 = 31 * 8, 치우침 방지
  }
  return code;
}

export const canonicalCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
