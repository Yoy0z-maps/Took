import { Canvas, Circle, Group, Path, Skia, type SkPath } from '@shopify/react-native-skia';
import { useMemo, useState, type PropsWithChildren } from 'react';
import { StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { DOT, INK, PAPER } from '@/theme';

/** 다시 그려도 모양이 바뀌지 않도록 크기에서 정해지는 난수를 쓴다. */
function randomFrom(seed: number) {
  let s = Math.floor(seed) % 2147483647 || 1;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

/** 손으로 그은 듯 살짝 흔들리는 둥근 네모. */
function wobblyBox(width: number, height: number, radius: number, seed: number, wobble: number): SkPath {
  const pad = 2.5;
  const w = width - pad * 2;
  const h = height - pad * 2;
  const r = Math.min(radius, w / 2, h / 2);
  const points: [number, number][] = [];
  const side = (x0: number, y0: number, x1: number, y1: number) => {
    const length = Math.hypot(x1 - x0, y1 - y0);
    // 완전히 둥근 모양에서 점이 겹치면 뾰족해진다.
    if (length < 4) return void points.push([x0, y0]);
    const n = Math.max(1, Math.round(length / 46));
    for (let i = 0; i <= n; i++) points.push([x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);
  };
  const corner = (cx: number, cy: number, from: number) => {
    for (const t of [0.25, 0.5, 0.75]) {
      const a = from + (t * Math.PI) / 2;
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  side(r, 0, w - r, 0);
  corner(w - r, r, -Math.PI / 2);
  side(w, r, w, h - r);
  corner(w - r, h - r, 0);
  side(w - r, h, r, h);
  corner(r, h - r, Math.PI / 2);
  side(0, h - r, 0, r);
  corner(r, r, Math.PI);

  const random = randomFrom(seed);
  // 작은 동그라미가 울퉁불퉁해지지 않게 크기에 맞춰 덜 흔든다.
  const shake = wobble * Math.min(1, Math.min(w, h) / 80);
  const p = points.map(([x, y]) => [x + pad + random() * shake, y + pad + random() * shake]);
  const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const builder = Skia.PathBuilder.Make();
  const start = mid(p[p.length - 1], p[0]);
  builder.moveTo(start[0], start[1]);
  p.forEach((point, i) => {
    const end = mid(point, p[(i + 1) % p.length]);
    builder.quadTo(point[0], point[1], end[0], end[1]);
  });
  builder.close();
  return builder.build();
}

interface BoxProps extends PropsWithChildren {
  fill?: string;
  line?: string;
  lineWidth?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** 연필로 테두리를 그린 상자. */
export function SketchBox({ children, fill = 'white', line = INK, lineWidth = 1.8, radius = 18, style }: BoxProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { width, height } = size;
  const paths = useMemo(
    () =>
      width && height
        ? [wobblyBox(width, height, radius, width * 7 + height * 13, 2.6), wobblyBox(width, height, radius, width * 3 + height * 29, 3.4)]
        : null,
    [width, height, radius],
  );
  return (
    <View
      style={style}
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.width !== width || layout.height !== height) setSize({ width: layout.width, height: layout.height });
      }}
    >
      {paths ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path path={paths[0]} color={fill} />
          <Path path={paths[1]} style="stroke" strokeWidth={lineWidth * 0.5} color={line} opacity={0.35} />
          <Path path={paths[0]} style="stroke" strokeWidth={lineWidth} strokeJoin="round" color={line} />
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}

/** 점선 모눈이 찍힌 스케치북 종이. */
export function Paper() {
  const { width, height } = useWindowDimensions();
  const dots = useMemo(() => {
    const builder = Skia.PathBuilder.Make();
    for (let y = 14; y < height; y += 24) for (let x = 14; x < width; x += 24) builder.addCircle(x, y, 1.1);
    return builder.build();
  }, [width, height]);
  return (
    <Canvas style={[StyleSheet.absoluteFill, { backgroundColor: PAPER }]} pointerEvents="none">
      <Path path={dots} color={DOT} />
    </Canvas>
  );
}

/** 스프링 한 칸의 간격과, 고리가 차지하는 높이. */
const RING_GAP = 26;
export const SPIRAL_HEIGHT = 30;

export const ringXs = (width: number, gap = RING_GAP) => {
  const count = Math.max(2, Math.floor((width - gap) / gap));
  return Array.from({ length: count }, (_, i) => (width - (count - 1) * gap) / 2 + i * gap);
};
export const RING = 'M 0 22 C -9 18 -8 3 0 3 C 5 3 5 10 3 14';
export const RING_COLOR = '#A79C8D';

/** 스케치북 위쪽의 스프링. 작은 그림에는 scale을 줄여 쓴다. */
export function Spiral({ width, scale = 1 }: { width: number; scale?: number }) {
  return (
    <Canvas style={{ width, height: SPIRAL_HEIGHT * scale }} pointerEvents="none">
      {ringXs(width / scale).map((x) => (
        <Group key={x} transform={[{ scale }, { translateX: x }]}>
          <Circle cx={0} cy={22} r={4} color={INK} opacity={0.75} />
          <Path path={RING} style="stroke" strokeWidth={2.4} strokeCap="round" color={RING_COLOR} />
        </Group>
      ))}
    </Canvas>
  );
}

/** 스프링이 달린 스케치북 한 장. 그림을 그리거나 보여 주는 곳은 모두 이것을 쓴다. */
export function SketchPage({ children, scale = 1, style }: PropsWithChildren<{ scale?: number; style?: StyleProp<ViewStyle> }>) {
  const [width, setWidth] = useState(0);
  return (
    <SketchBox radius={12 * scale} lineWidth={scale < 1 ? 1.4 : 1.8} style={{ padding: 6 * scale, paddingTop: 2 }}>
      <View
        style={{ height: SPIRAL_HEIGHT * scale }}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
        {width ? <Spiral width={width} scale={scale} /> : null}
      </View>
      <View style={style}>{children}</View>
    </SketchBox>
  );
}

const DOODLES = {
  star: 'M20 4 L25 15 L37 16 L28 24 L31 36 L20 30 L10 36 L12 24 L3 16 L15 15 Z',
  heart: 'M20 35 C2 22 3 7 13 7 C18 7 20 12 20 14 C21 11 24 6 29 7 C39 9 36 23 20 35 Z',
  cloud: 'M10 30 C1 30 2 19 10 19 C10 9 24 7 26 16 C36 13 40 29 30 30 Z',
  pencil: 'M7 33 L9 24 L28 5 L35 12 L16 31 Z M9 24 L16 31 M24 9 L31 16',
  wave: 'M3 22 C8 10 12 10 15 21 C18 32 22 32 25 21 C28 10 32 11 37 20',
} as const;

export function Doodle({ name, fill, size = 40, style }: { name: keyof typeof DOODLES; fill?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const transform = [{ scale: size / 40 }];
  return (
    <Canvas style={[{ width: size, height: size }, style]} pointerEvents="none">
      {fill ? <Path path={DOODLES[name]} color={fill} transform={[{ translateX: 2 }, { translateY: 2 }, ...transform]} /> : null}
      <Path path={DOODLES[name]} style="stroke" strokeWidth={2} strokeCap="round" strokeJoin="round" color={INK} transform={transform} />
    </Canvas>
  );
}

/** 크레용으로 여러 번 문지른 밑줄. */
export function Crayon({ width, color }: { width: number; color: string }) {
  const w = width;
  return (
    <Canvas style={{ width: w, height: 24 }} pointerEvents="none">
      <Path
        path={`M 8 12 C ${w * 0.3} 6 ${w * 0.7} 7 ${w - 10} 9 C ${w * 0.7} 12 ${w * 0.3} 13 14 17 C ${w * 0.4} 15 ${w * 0.7} 16 ${w - 24} 17`}
        style="stroke"
        strokeWidth={7}
        strokeCap="round"
        strokeJoin="round"
        color={color}
      />
    </Canvas>
  );
}
