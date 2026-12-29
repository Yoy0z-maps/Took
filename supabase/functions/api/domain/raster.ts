// 선으로 저장한 그림을 PNG로 바꾼다. 앱의 Skia를 쓸 수 없는 서버에서 툭AI에게 보여 줄 때만 쓴다.
import { encode } from "fast-png";
import type { Stroke } from "./games.ts";

const CANVAS = 1080;

export function rasterize(strokes: Stroke[], side: number): Uint8Array {
  const data = new Uint8Array(side * side * 3).fill(255);
  const scale = side / CANVAS;
  for (const { color, width, points } of strokes) {
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const r = (width * scale) / 2;
    const path = flatten(points.map((p) => p * scale));
    for (let i = 0; i < path.length; i++) {
      const [ax, ay] = path[Math.max(0, i - 1)];
      const [bx, by] = path[i];
      const [dx, dy] = [bx - ax, by - ay];
      const length = dx * dx + dy * dy;
      const from = (v: number) => Math.max(0, Math.floor(v - r - 1));
      const to = (v: number) => Math.min(side - 1, Math.ceil(v + r + 1));
      for (let y = from(Math.min(ay, by)); y <= to(Math.max(ay, by)); y++) {
        for (let x = from(Math.min(ax, bx)); x <= to(Math.max(ax, bx)); x++) {
          const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
          if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= r) {
            data.set(rgb, (y * side + x) * 3);
          }
        }
      }
    }
  }
  return encode({ width: side, height: side, data, channels: 3, depth: 8 });
}

/** 앱의 drawing/strokes.ts와 같은 곡선을 짧은 직선으로 나눈다. */
function flatten(p: number[]): [number, number][] {
  const out: [number, number][] = [[p[0], p[1]]];
  for (let i = 2; i + 3 < p.length; i += 2) {
    const [x0, y0] = out[out.length - 1];
    const [x2, y2] = [(p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2];
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const u = 1 - t;
      out.push([
        u * u * x0 + 2 * u * t * p[i] + t * t * x2,
        u * u * y0 + 2 * u * t * p[i + 1] + t * t * y2,
      ]);
    }
  }
  out.push([p[p.length - 2], p[p.length - 1]]);
  return out;
}
