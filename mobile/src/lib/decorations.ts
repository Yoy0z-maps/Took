/** KLIPY의 GIF. 파일은 저장하지 않고 받은 주소를 그대로 쓴다. */
export interface Gif {
  id: string;
  url: string;
  /** 너비 ÷ 높이 */
  ratio: number;
}
/** x, y는 가운데의 위치, size는 글자 크기나 GIF의 너비. 모두 그림 한 변을 1로 본 값이라 화면 크기와 상관없다. angle은 도(°)다. */
interface Place {
  x: number;
  y: number;
  size: number;
  angle: number;
}
export type TextDecoration = Place & { kind: 'TEXT'; text: string; color: string; fill: boolean };
export type GifDecoration = Place & { kind: 'GIF' } & Gif;
export type Decoration = TextDecoration | GifDecoration;
/** 꾸미는 동안에는 순서가 바뀌어도 알아보도록 번호를 붙인다. */
export type Draft = Decoration & { key: number };

/** 서버의 domain/decorations.ts와 같은 값. */
export const MAX_DECORATIONS = 20;
export const MAX_GIFS = 5;
export const MAX_TEXT = 60;
const MAX_LINES = 5;
const SIZES = { TEXT: [0.04, 0.6], GIF: [0.1, 1.2] } as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export interface Move {
  /** 그림 한 변을 1로 본 거리. */
  dx?: number;
  dy?: number;
  scale?: number;
  /** 도(°) */
  turn?: number;
}

export function moved<T extends Decoration>(item: T, { dx = 0, dy = 0, scale = 1, turn = 0 }: Move): T {
  const [min, max] = SIZES[item.kind];
  return {
    ...item,
    x: clamp(item.x + dx, 0, 1),
    y: clamp(item.y + dy, 0, 1),
    size: clamp(item.size * scale, min, max),
    angle: (item.angle + turn) % 360,
  };
}

/** 이모지는 두 글자로 세는 것이 많아 서버처럼 코드 포인트로 센다. */
export const fit = (text: string) => [...text.split('\n').slice(0, MAX_LINES).join('\n')].slice(0, MAX_TEXT).join('');

/** 서버로 보낼 것. 아무것도 적지 않은 글자는 뺀다. */
export const finished = (drafts: Draft[]): Decoration[] =>
  drafts.filter((d) => d.kind === 'GIF' || d.text.trim()).map(({ key: _, ...decoration }) => decoration);

/** 색 위에 얹은 글자가 보이도록 밝은 색에는 어두운 글자를 쓴다. */
export function isLight(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 160;
}
