import { ImageFormat, PaintStyle, Skia, StrokeCap, StrokeJoin, type SkPathBuilder } from '@shopify/react-native-skia';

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

/** 서버에 보낼 PNG. size를 작게 주면 위젯용 흐린 그림이 된다. */
export function renderPng(strokes: Stroke[], size = CANVAS_SIZE): Uint8Array {
  const surface = Skia.Surface.MakeOffscreen(size, size);
  if (!surface) throw new Error('그림을 저장할 수 없어요.');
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
  if (!image) throw new Error('그림을 저장할 수 없어요.');
  return image.encodeToBytes(ImageFormat.PNG);
}
