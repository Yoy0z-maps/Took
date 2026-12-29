/** DRAW: 제시어나 앞 그림을 보고 그리기 / GUESS: 제시어 추측. HINT와 DESCRIBE는 예전 릴레이의 글 차례로, 기록에만 남아 있다. */
export type Role = "HINT" | "DRAW" | "DESCRIBE" | "GUESS";
export type Content = "PROMPT" | "TEXT" | "DRAWING";
export type Difficulty = "EASY" | "NORMAL";

export const outputOf = (role: Role): Content => (role === "GUESS" ? "TEXT" : "DRAWING");
