import { type Mode, MODES } from "./games.ts";

/** 제시어를 쓰는 곳. RELAY는 이어 그리기다. */
export type Kind = "RELAY" | Mode;
export const KINDS: Kind[] = ["RELAY", ...MODES];
