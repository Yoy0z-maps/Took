import {
  FilterMode,
  ImageFormat,
  MipmapMode,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  type SkCanvas,
  type SkFont,
  type SkImage,
  type SkTypeface,
} from '@shopify/react-native-skia';
import { DOODLES, RING, RING_COLOR, ringXs, wobblyBox } from '@/components/sketch';
import { t } from '@/i18n';
import { APP_NAME, CRAYON, INK, PAPER, RED, SOFT } from '@/theme';

export const RATIOS = {
  '9:16': [1080, 1920],
  '4:5': [1080, 1350],
  '1:1': [1080, 1080],
} as const;
export type Ratio = keyof typeof RATIOS;

export interface CardSpec {
  /** 바탕색. 게임마다 다르다. */
  color: string;
  /** 제목 위의 작은 글. */
  eyebrow: string;
  title: string;
  /** 스케치북에 붙일 그림. 없으면 words를 크게 적는다. */
  picture: SkImage | null;
  words?: { label: string; text: string }[];
  /** 그림 모서리에 붙이는 동그란 스티커. 큰 글과 작은 글. */
  sticker?: { big: string; small: string };
  /** 툭AI의 말풍선. */
  comment?: string;
  /** 그린 사람, 날짜처럼 사용자가 켠 것만 넣는다. */
  credit?: string;
}

const paint = (color: string, stroke = 0) => {
  const p = Skia.Paint();
  p.setAntiAlias(true);
  p.setColor(Skia.Color(color));
  if (stroke) {
    p.setStyle(PaintStyle.Stroke);
    p.setStrokeWidth(stroke);
    p.setStrokeCap(StrokeCap.Round);
    p.setStrokeJoin(StrokeJoin.Round);
  }
  return p;
};

/** 글자마다 그 글자가 있는 첫 글꼴로 쓴다. 어디에도 없는 글자(이모지 등)는 네모로 보이므로 뺀다. */
export function makePen(faces: SkTypeface[]) {
  const fonts = new Map<string, SkFont>();
  const glyphs = new Map<string, { font: SkFont; width: number } | null>();
  const at = (face: number, size: number) => {
    const key = `${face}:${size}`;
    if (!fonts.has(key)) fonts.set(key, Skia.Font(faces[face], size));
    return fonts.get(key)!;
  };
  return (c: string, size: number) => {
    const key = `${size}:${c}`;
    if (!glyphs.has(key)) {
      const face = faces.findIndex((_, i) => c === ' ' || at(i, 20).getGlyphIDs(c).every((id) => id !== 0));
      const font = face < 0 ? null : at(face, size);
      glyphs.set(key, font && { font, width: font.getGlyphWidths(font.getGlyphIDs(c))[0] });
    }
    return glyphs.get(key)!;
  };
}
export type Pen = ReturnType<typeof makePen>;

const clean = (text: string, pen: Pen) => [...text].filter((c) => pen(c, 20)).join('').replace(/ +/g, ' ').trim();

/** 자간을 좁혀 한 줄을 쓰고, 너비를 돌려준다. canvas가 없으면 재기만 한다. */
function line(canvas: SkCanvas | null, text: string, x: number, y: number, size: number, pen: Pen, color: string): number {
  const p = paint(color);
  let at = x;
  for (const c of text) {
    const glyph = pen(c, size);
    if (!glyph) continue;
    canvas?.drawText(c, at, y, p, glyph.font);
    at += glyph.width - size * 0.045;
  }
  return at - x + size * 0.045;
}
const measure = (text: string, size: number, pen: Pen) => line(null, text, 0, 0, size, pen, INK);
const centered = (canvas: SkCanvas, text: string, cx: number, y: number, size: number, pen: Pen, color: string) =>
  line(canvas, text, cx - measure(text, size, pen) / 2, y, size, pen, color);

/**
 * 줄을 나눌 수 있는 가장 작은 조각. 한국어와 영어는 낱말, 일본어와 중국어는 글자다.
 * 가타카나로 쓴 말은 끊지 않고, 닫는 문장 부호와 작은 가나는 앞 글자에, 여는 괄호는 뒤 글자에 붙인다.
 */
const PIECES =
  /\s+|[「『（《【［“]*(?:[ァ-ヿ]+|[\u3040-\u30ff\u3400-\u9fff])[、。，．！？：；」』）》】］”…・ーぁぃぅぇぉっゃゅょ々!?,.:;)]*|[^\s\u3040-\u30ff\u3400-\u9fff「『（《【［“]+|./gu;

/** 조각 단위로 줄을 나눈다. 한 조각이 너무 길면 글자에서 끊고 broken을 켠다. */
function wrap(text: string, size: number, width: number, pen: Pen): { lines: string[]; broken: boolean } {
  const lines: string[] = [];
  let now = '';
  let broken = false;
  const push = () => {
    if (now.trim()) lines.push(now.trim());
    now = '';
  };
  for (const piece of text.match(PIECES) ?? []) {
    if (measure((now + piece).trim(), size, pen) <= width) {
      now += piece;
      continue;
    }
    push();
    for (const c of piece) {
      if (measure(now + c, size, pen) > width) {
        broken = true;
        push();
      }
      now += c;
    }
  }
  push();
  return { lines, broken };
}

/** 마지막 줄에 한 낱말만 남지 않게, 줄 수를 지키면서 폭을 좁힌다. */
function balance(text: string, size: number, width: number, lines: string[], pen: Pen) {
  let best = lines;
  for (let w = width - 40; lines.length > 1 && w > width / 2; w -= 40) {
    const next = wrap(text, size, w, pen);
    // 좁아서 낱말이 끊겼으면 그 전이 가장 좋다.
    if (next.lines.length !== lines.length || next.broken) break;
    best = next.lines;
  }
  return best;
}

/** 줄 수를 넘지 않는 가장 큰 글자 크기를 찾는다. */
function fit(text: string, sizes: number[], width: number, maxLines: number, pen: Pen) {
  for (const size of sizes) {
    const { lines, broken } = wrap(text, size, width, pen);
    if (lines.length <= maxLines) return { size, lines: broken ? lines : balance(text, size, width, lines, pen) };
  }
  const size = sizes[sizes.length - 1];
  const lines = wrap(text, size, width, pen).lines.slice(0, maxLines);
  lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  return { size, lines };
}

/** 앱의 상자와 같은, 손으로 그은 네모. k는 선과 모서리의 배율이다. */
function box(canvas: SkCanvas, x: number, y: number, w: number, h: number, fill: string, k = 3, radius = 14) {
  const path = (seed: number) => Skia.Path.MakeFromSVGString(wobblyBox(w / k, h / k, radius, seed, 2.2))!;
  canvas.save();
  canvas.translate(x, y);
  canvas.scale(k, k);
  canvas.drawPath(path(w + h), paint(fill));
  const faint = paint(INK, 0.9);
  faint.setAlphaf(0.35);
  canvas.drawPath(path(w * 2 + h), faint);
  canvas.drawPath(path(w + h), paint(INK, 1.8));
  canvas.restore();
}

function doodle(canvas: SkCanvas, name: keyof typeof DOODLES, x: number, y: number, size: number, fill: string, angle = 0) {
  const path = Skia.Path.MakeFromSVGString(DOODLES[name])!;
  canvas.save();
  canvas.translate(x, y);
  canvas.rotate(angle, size / 2, size / 2);
  canvas.scale(size / 40, size / 40);
  canvas.save();
  canvas.translate(1.5, 1.5);
  canvas.drawPath(path, paint(fill));
  canvas.restore();
  canvas.drawPath(path, paint(INK, 1.7));
  canvas.restore();
}

/** 톱니 모양 스티커. 살짝 기울여 붙인다. */
function sticker(canvas: SkCanvas, cx: number, cy: number, r: number, big: string, small: string, pen: Pen) {
  const teeth = 14;
  const builder = Skia.PathBuilder.Make();
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const d = i % 2 ? r * 0.88 : r;
    const [x, y] = [Math.cos(a) * d, Math.sin(a) * d];
    if (i) builder.lineTo(x, y);
    else builder.moveTo(x, y);
  }
  builder.close();
  const path = builder.build();
  canvas.save();
  canvas.translate(cx, cy);
  canvas.rotate(10, 0, 0);
  const shade = paint(INK);
  shade.setAlphaf(0.16);
  canvas.save();
  canvas.translate(7, 9);
  canvas.drawPath(path, shade);
  canvas.restore();
  canvas.drawPath(path, paint(RED));
  canvas.drawPath(path, paint(INK, 5));
  const size = Math.min(r * 0.82, (r * 1.45 * 100) / measure(big, 100, pen));
  centered(canvas, small, 0, -size * 0.42, r * 0.27, pen, 'white');
  centered(canvas, big, 0, size * 0.42, size, pen, 'white');
  canvas.restore();
}

/** 툭AI의 얼굴. */
function robot(canvas: SkCanvas, x: number, y: number, size: number, color: string) {
  canvas.save();
  canvas.translate(x, y);
  canvas.scale(size / 100, size / 100);
  canvas.drawLine(50, 22, 50, 6, paint(INK, 5));
  canvas.drawCircle(50, 6, 7, paint(RED));
  canvas.drawCircle(50, 6, 7, paint(INK, 4));
  box(canvas, 6, 20, 88, 74, color, 2.6, 9);
  canvas.drawCircle(34, 52, 6.5, paint(INK));
  canvas.drawCircle(66, 52, 6.5, paint(INK));
  canvas.drawPath(Skia.Path.MakeFromSVGString('M 37 69 Q 50 82 63 69')!, paint(INK, 5));
  canvas.restore();
}

/** 카드 한 장을 PNG로 그린다. 화면에 보이는 미리 보기도 이 그림이라, 본 그대로 나간다. */
export function renderCard(spec: CardSpec, ratio: Ratio, pen: Pen, logo: Pen): Uint8Array {
  const [W, H] = RATIOS[ratio];
  const surpen = Skia.Surface.MakeOffscreen(W, H);
  if (!surpen) throw new Error(t.share.cantMake);
  const canvas = surpen.getCanvas();
  const tall = ratio === '9:16';
  const square = ratio === '1:1';

  // 바탕: 크레용 색 종이와 점
  canvas.drawColor(Skia.Color(spec.color));
  const dot = paint('white');
  dot.setAlphaf(0.55);
  for (let y = 36; y < H; y += 60) for (let x = 30; x < W; x += 60) canvas.drawCircle(x, y, 4, dot);

  // 인스타그램 스토리는 위아래를 화면 단추가 가리므로 세로 카드는 넉넉히 비운다.
  const top = tall ? 230 : square ? 44 : 64;
  const bottom = H - (tall ? 250 : square ? 40 : 56);

  // 제목
  const title = fit(clean(spec.title, pen), square ? [84, 72, 62] : [108, 92, 78, 66], W - 150, square ? 1 : 2, pen);
  let y = top + (square ? 36 : 46);
  centered(canvas, spec.eyebrow, W / 2, y, square ? 38 : 46, pen, INK);
  y += square ? 8 : 16;
  for (const text of title.lines) {
    y += title.size * 0.98;
    centered(canvas, text, W / 2, y, title.size, pen, INK);
  }
  const headEnd = y + (square ? 48 : 56);

  // 아래쪽: 말풍선과 앱 이름
  const footY = bottom;
  const credit = spec.credit ? clean(spec.credit, pen) : '';
  line(canvas, APP_NAME, 70, footY, square ? 66 : 84, logo, INK);
  const tagline = credit || t.card.tagline;
  const small = fit(tagline, square ? [36, 30, 26] : [42, 36, 30], W - 330, 1, pen);
  line(canvas, small.lines[0], W - 70 - measure(small.lines[0], small.size, pen), footY - 4, small.size, pen, INK);
  let floor = footY - (square ? 76 : 104);
  if (spec.comment) {
    const inner = W - 140 - 190 - 72;
    const said = fit(clean(spec.comment, pen), square ? [40, 36, 32] : [48, 42, 38], inner, square ? 2 : 3, pen);
    const step = said.size * 1.16;
    const h = Math.max(square ? 118 : 150, said.lines.length * step + (square ? 44 : 60));
    const by = floor - h;
    robot(canvas, 70, by + h / 2 - (square ? 62 : 74), square ? 124 : 148, spec.color === CRAYON.blue ? CRAYON.yellow : CRAYON.blue);
    box(canvas, 70 + 180, by, W - 140 - 180, h, 'white', 3, 10);
    const tail = Skia.Path.MakeFromSVGString(`M ${70 + 187} ${by + h / 2 - 20} L ${70 + 158} ${by + h / 2 + 4} L ${70 + 187} ${by + h / 2 + 20}`)!;
    canvas.drawPath(tail, paint('white'));
    canvas.drawPath(tail, paint(INK, 5.4));
    said.lines.forEach((text, i) =>
      line(canvas, text, 70 + 180 + 38, by + h / 2 - ((said.lines.length - 1) * step) / 2 + i * step + said.size * 0.34, said.size, pen, INK),
    );
    floor = by - (square ? 28 : 44);
  }

  // 스케치북. 남은 자리에서 가장 크게, 가운데에 둔다.
  const ring = square ? 46 : 62;
  const pad = square ? 16 : 24;
  const side = Math.min(W - 140 - pad * 2, floor - headEnd - ring - pad);
  const pw = side + pad * 2;
  const ph = side + ring + pad;
  const px = (W - pw) / 2;
  const py = headEnd + (floor - headEnd - ph) / 2;
  canvas.save();
  canvas.rotate(square ? -0.8 : -1.2, W / 2, py + ph / 2);
  const shade = paint(INK);
  shade.setAlphaf(0.14);
  canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(px + 14, py + 18, pw, ph), 40, 40), shade);
  box(canvas, px, py, pw, ph, 'white', 3, 13);
  const page = Skia.XYWHRect(px + pad, py + ring, side, side);
  if (spec.picture) {
    canvas.save();
    canvas.clipRRect(Skia.RRectXY(page, 24, 24), 1, true);
    canvas.drawImageRectOptions(spec.picture, Skia.XYWHRect(0, 0, spec.picture.width(), spec.picture.height()), page, FilterMode.Linear, MipmapMode.Linear);
    canvas.restore();
  } else {
    const rows = spec.words ?? [];
    const each = side / Math.max(1, rows.length);
    rows.forEach((row, i) => {
      const words = fit(clean(row.text, pen), [100, 84, 70, 58, 48, 40], side - 90, 3, pen);
      const h = words.lines.length * words.size * 1.12;
      const start = page.y + each * i + (each - h - 56) / 2;
      centered(canvas, row.label, W / 2, start + 40, square ? 36 : 44, pen, SOFT);
      words.lines.forEach((text, n) => centered(canvas, text, W / 2, start + 56 + (n + 0.86) * words.size * 1.12, words.size, pen, INK));
      if (i) canvas.drawLine(page.x + 60, page.y + each * i, page.x + side - 60, page.y + each * i, paint('#EADFCB', 5));
    });
  }
  const k = square ? 1.9 : 2.5;
  const loop = Skia.Path.MakeFromSVGString(RING)!;
  for (const x of ringXs(pw / k)) {
    canvas.save();
    canvas.translate(px, py - ring * 0.42);
    canvas.scale(k, k);
    canvas.translate(x, 0);
    canvas.drawCircle(0, 22, 4, paint(INK));
    canvas.drawPath(loop, paint(RING_COLOR, 2.4));
    canvas.restore();
  }
  canvas.restore();

  // 장식은 그림을 가리지 않게 종이 바깥 모서리에만 둔다.
  if (tall) {
    doodle(canvas, 'star', 78, top + 10, 84, PAPER, -12);
    doodle(canvas, 'heart', W - 160, top + 36, 74, CRAYON.pink, 12);
  } else if (!square) {
    doodle(canvas, 'star', 56, top + 4, 70, PAPER, -12);
    doodle(canvas, 'heart', W - 128, top + 22, 62, CRAYON.pink, 12);
  }
  if (spec.sticker) {
    // 옆에 자리가 있으면 종이 밖으로 더 내보내 그림을 덜 가린다.
    const r = square ? 96 : 116;
    sticker(canvas, Math.min(px + pw + r * 0.45, W - r - 12), py + ph - r * (spec.comment ? 0.75 : 0.4), r, spec.sticker.big, spec.sticker.small, pen);
  }

  surpen.flush();
  const image = surpen.makeImageSnapshot().makeNonTextureImage();
  if (!image) throw new Error(t.share.cantMake);
  return image.encodeToBytes(ImageFormat.PNG);
}
