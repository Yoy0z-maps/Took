/** HINT: 글을 보고 다른 글로 / DRAW: 그림으로 / DESCRIBE: 그림을 보고 글로 / GUESS: 제시어 추측 */
export type Role = "HINT" | "DRAW" | "DESCRIBE" | "GUESS";
export type Content = "PROMPT" | "TEXT" | "DRAWING";
export type Difficulty = "EASY" | "NORMAL";

export const outputOf = (role: Role): Content => (role === "DRAW" ? "DRAWING" : "TEXT");
