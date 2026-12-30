import { invalid } from "../errors.ts";
import { ERRORS } from "../i18n.ts";
import { lengthOf } from "./text.ts";

export const MAX_DECORATIONS = 20;
const MAX_GIFS = 5;
const MAX_TEXT = 60;
const MAX_LINES = 5;
/** KLIPY가 GIF를 주는 곳. 다른 주소를 받으면 보는 사람의 휴대폰이 아무 서버에나 접속하게 된다. */
const GIF_HOSTS = ["static.klipy.com", "static1.klipy.com", "static2.klipy.com"];

/** x, y는 가운데의 위치, size는 글자 크기나 GIF의 너비. 모두 그림 한 변을 1로 본 값이고 angle은 도(°)다. */
interface Place {
  x: number;
  y: number;
  size: number;
  angle: number;
}
export type Decoration =
  | Place & { kind: "TEXT"; text: string; color: string; fill: boolean }
  | Place & { kind: "GIF"; id: string; url: string; ratio: number };

const bad = () => invalid(ERRORS.BAD_REQUEST);

function number(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max)) throw bad();
  return Math.round(value * 10_000) / 10_000;
}

function gifUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 500 || !URL.canParse(value)) throw bad();
  const { protocol, host, username, password } = new URL(value);
  if (protocol !== "https:" || !GIF_HOSTS.includes(host) || username || password) throw bad();
  return value; // KLIPY가 준 주소를 고치지 않고 그대로 쓴다.
}

function decoration(value: unknown): Decoration {
  if (!value || typeof value !== "object") throw bad();
  const v = value as Record<string, unknown>;
  const place = {
    x: number(v.x, 0, 1),
    y: number(v.y, 0, 1),
    size: number(v.size, 0.02, 2),
    angle: number(v.angle, -360, 360),
  };
  if (v.kind === "TEXT") {
    const text = typeof v.text === "string" ? v.text.replace(/\r\n?/g, "\n").trim() : "";
    if (!text || lengthOf(text) > MAX_TEXT || text.split("\n").length > MAX_LINES) throw bad();
    if (typeof v.color !== "string" || !/^#[0-9a-f]{6}$/i.test(v.color)) throw bad();
    return { kind: "TEXT", ...place, text, color: v.color, fill: v.fill === true };
  }
  if (v.kind === "GIF") {
    if (typeof v.id !== "string" || !v.id || v.id.length > 200) throw bad();
    return {
      kind: "GIF",
      ...place,
      id: v.id,
      url: gifUrl(v.url),
      ratio: number(v.ratio, 0.1, 10),
    };
  }
  throw bad();
}

/** 앱이 보낸 꾸미기를 확인하고, 아는 값만 남긴다. */
export function readDecorations(value: unknown): Decoration[] {
  if (!Array.isArray(value) || value.length > MAX_DECORATIONS) throw bad();
  const all = value.map(decoration);
  if (all.filter((d) => d.kind === "GIF").length > MAX_GIFS) throw bad();
  return all;
}
