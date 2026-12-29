import { FilterMode, ImageFormat, MipmapMode, PaintStyle, Skia, StrokeCap, StrokeJoin, type SkImage, type SkPathBuilder } from '@shopify/react-native-skia';
import { RING, RING_COLOR, ringXs } from '@/components/sketch';
import { t } from '@/i18n';
import { INK } from '@/theme';

/** 그림은 화면 크기와 상관없이 1080×1080 좌표로 저장한다. */
export const CANVAS_SIZE = 1080;

export interface Stroke {
  color: string;
  width: number;
  /** x0, y0, x1, y1, ... */
  points: number[];
}

/** 점 사이를 곡선으로 이어 손으로 그린 선을 부드럽게 만든다. UI 스레드에서도 쓴다. */
export function trace(builder: SkPathBuilder, p: number[], scale = 1): void {
  'worklet';
  if (p.length < 2) return;
  const at = (i: number) => p[i] * scale;
  builder.moveTo(at(0), at(1));
  for (let i = 2; i + 3 < p.length; i += 2) {
    builder.quadTo(at(i), at(i + 1), (at(i) + at(i + 2)) / 2, (at(i + 1) + at(i + 3)) / 2);
  }
  // 한 번 콕 찍은 점도 보이도록 마지막 점까지 선을 긋는다.
  builder.lineTo(at(p.length - 2), at(p.length - 1));
}

export function renderImage(strokes: Stroke[], size = CANVAS_SIZE): SkImage {
  const surface = Skia.Surface.MakeOffscreen(size, size);
  if (!surface) throw new Error(t.image.cantSave);
  const canvas = surface.getCanvas();
  const scale = size / CANVAS_SIZE;
  canvas.drawColor(Skia.Color('white'));
  for (const stroke of strokes) {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeCap(StrokeCap.Round);
    paint.setStrokeJoin(StrokeJoin.Round);
    paint.setStrokeWidth(stroke.width * scale);
    paint.setColor(Skia.Color(stroke.color));
    const builder = Skia.PathBuilder.Make();
    trace(builder, stroke.points, scale);
    canvas.drawPath(builder.build(), paint);
  }
  surface.flush();
  const image = surface.makeImageSnapshot().makeNonTextureImage();
  if (!image) throw new Error(t.image.cantSave);
  return image;
}

/** 서버에 보낼 PNG. size를 작게 주면 위젯용 흐린 그림이 된다. */
export const renderPng = (strokes: Stroke[], size = CANVAS_SIZE): Uint8Array =>
  renderImage(strokes, size).encodeToBytes(ImageFormat.PNG);

/** 사진이나 그림의 가운데를 정사각형으로 잘라 작은 PNG로 만든다. */
export function squarePng(encoded: Uint8Array, size: number): Uint8Array {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(encoded));
  const surface = Skia.Surface.MakeOffscreen(size, size);
  if (!image || !surface) throw new Error(t.image.cantReadPhoto);
  const side = Math.min(image.width(), image.height());
  const from = Skia.XYWHRect((image.width() - side) / 2, (image.height() - side) / 2, side, side);
  const canvas = surface.getCanvas();
  canvas.drawColor(Skia.Color('white'));
  canvas.drawImageRectOptions(image, from, Skia.XYWHRect(0, 0, size, size), FilterMode.Linear, MipmapMode.Linear);
  surface.flush();
  const small = surface.makeImageSnapshot().makeNonTextureImage();
  if (!small) throw new Error(t.image.cantSavePhoto);
  return small.encodeToBytes(ImageFormat.PNG);
}

/** 위젯에 넣을 그림. 위젯에서는 스프링을 그리기 어려워 그림 파일에 미리 그려 둔다. */
export function sketchbookPng(encoded: Uint8Array, size = 480): Uint8Array {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(encoded));
  const surface = Skia.Surface.MakeOffscreen(size, size);
  if (!image || !surface) throw new Error(t.image.cantRead);
  const canvas = surface.getCanvas();
  const top = size * 0.05;
  const line = size * 0.016;
  const page = Skia.RRectXY(Skia.XYWHRect(line, top, size - line * 2, size - top - line), size * 0.07, size * 0.07);
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color('white'));
  canvas.drawRRect(page, fill);

  const side = size * 0.8;
  const target = Skia.XYWHRect((size - side) / 2, size - side - line * 2, side, side);
  const from = Skia.XYWHRect(0, 0, image.width(), image.height());
  canvas.drawImageRectOptions(image, from, target, FilterMode.Linear, MipmapMode.Linear);

  const pen = Skia.Paint();
  pen.setAntiAlias(true);
  pen.setStyle(PaintStyle.Stroke);
  pen.setStrokeCap(StrokeCap.Round);
  pen.setStrokeWidth(line);
  pen.setColor(Skia.Color(INK));
  canvas.drawRRect(page, pen);

  // 위젯에서는 작게 보이므로 고리를 크고 적게 그린다.
  const scale = size / 200;
  const ring = Skia.Path.MakeFromSVGString(RING);
  fill.setColor(Skia.Color(INK));
  pen.setColor(Skia.Color(RING_COLOR));
  pen.setStrokeWidth(3);
  for (const x of ringXs(200)) {
    canvas.save();
    canvas.scale(scale, scale);
    canvas.translate(x, 0);
    canvas.drawCircle(0, 22, 4, fill);
    if (ring) canvas.drawPath(ring, pen);
    canvas.restore();
  }
  surface.flush();
  const done = surface.makeImageSnapshot().makeNonTextureImage();
  if (!done) throw new Error(t.image.cantSave);
  return done.encodeToBytes(ImageFormat.PNG);
}
