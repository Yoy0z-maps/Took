import { decode, encode } from "fast-png";
import { DomainError, invalid } from "../errors.ts";
import { ERRORS, fill } from "../i18n.ts";

export const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 1080;
const PREVIEW_SIDE = 6;
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface Drawing {
  original: Uint8Array;
  /** 6px로 줄인 그림. 앱이 크게 늘려 그리면 색 뭉치만 보인다. 24px에서는 도넛이나 우산을 알아볼 수 있었다. */
  blurred: Uint8Array;
}

/** 업로드를 검증하고 메타데이터 없는 PNG와 흐린 미리보기를 만든다. */
export function processDrawing(data: Uint8Array): Drawing {
  if (data.length > MAX_BYTES) {
    throw new DomainError(413, "FILE_TOO_LARGE", ERRORS.FILE_TOO_LARGE);
  }
  if (data.length < 33 || SIGNATURE.some((b, i) => data[i] !== b)) {
    throw invalid(ERRORS.PNG_ONLY);
  }
  // 압축을 풀기 전에 헤더의 크기부터 확인한다.
  const header = new DataView(data.buffer, data.byteOffset);
  const [width, height] = [header.getUint32(16), header.getUint32(20)];
  if (!width || !height || Math.max(width, height) > MAX_SIDE) {
    throw invalid(fill(ERRORS.IMAGE_SIZE, { max: MAX_SIDE }));
  }
  let image;
  try {
    image = decode(data);
  } catch {
    throw invalid(ERRORS.UNREADABLE);
  }
  if (image.depth !== 8 || image.palette || image.channels < 3) {
    throw invalid(ERRORS.PNG_FORMAT);
  }

  const { channels, data: source } = image;
  const rgb = new Uint8Array(width * height * 3);
  let blank = true;
  for (let i = 0; i < width * height; i++) {
    const alpha = channels === 4 ? source[i * 4 + 3] / 255 : 1;
    for (let c = 0; c < 3; c++) {
      const value = Math.round(source[i * channels + c] * alpha + 255 * (1 - alpha));
      rgb[i * 3 + c] = value;
      if (value !== rgb[c]) blank = false;
    }
  }
  if (blank) throw invalid(ERRORS.EMPTY_DRAWING, "EMPTY_DRAWING");
  return {
    original: encode({ width, height, data: rgb, channels: 3, depth: 8 }),
    blurred: shrink(rgb, width, height, PREVIEW_SIDE),
  };
}

/** 저장해 둔 그림을 툭AI에게 보낼 크기로 줄인다. 모든 후보에 같은 크기를 쓴다. */
export function resize(png: Uint8Array, side: number): Uint8Array {
  const { data, width, height } = decode(png);
  return shrink(data as Uint8Array, width, height, side);
}

function shrink(rgb: Uint8Array, width: number, height: number, side: number): Uint8Array {
  const scale = Math.min(1, side / Math.max(width, height));
  const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  const sums = new Float64Array(w * h * 3);
  const counts = new Uint32Array(w * h);
  for (let y = 0; y < height; y++) {
    const row = Math.min(h - 1, Math.floor((y * h) / height)) * w;
    for (let x = 0; x < width; x++) {
      const cell = row + Math.min(w - 1, Math.floor((x * w) / width));
      const pixel = (y * width + x) * 3;
      counts[cell]++;
      for (let c = 0; c < 3; c++) sums[cell * 3 + c] += rgb[pixel + c];
    }
  }
  const out = Uint8Array.from(sums, (sum, i) => Math.round(sum / counts[Math.floor(i / 3)]));
  return encode({ width: w, height: h, data: out, channels: 3, depth: 8 });
}
