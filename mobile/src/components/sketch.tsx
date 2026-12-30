import { useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type PropsWithChildren } from 'react';
import { StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { DOT, INK, PAPER } from '@/theme';

// Skia의 Canvas는 하나마다 전용 그래픽 표면을 쓴다. 화면이 쌓여 수십 개가 되면 Android에서
// 모두 지워지므로, 움직이지 않는 그림은 SVG로 그리고 Skia는 손으로 그리는 곳에만 쓴다.

/** 다시 그려도 모양이 바뀌지 않도록 크기에서 정해지는 난수를 쓴다. */
function randomFrom(seed: number) {
  let s = Math.floor(seed) % 2147483647 || 1;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}

/** 손으로 그은 듯 살짝 흔들리는 둥근 네모. */
export function wobblyBox(width: number, height: number, radius: number, seed: number, wobble: number): string {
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
  const at = (point: number[]) => `${point[0].toFixed(1)} ${point[1].toFixed(1)}`;
  const curves = p.map((point, i) => `Q ${at(point)} ${at(mid(point, p[(i + 1) % p.length]))}`);
  return `M ${at(mid(p[p.length - 1], p[0]))} ${curves.join(' ')} Z`;
}

interface BoxProps extends PropsWithChildren {
  fill?: string;
  line?: string;
  lineWidth?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** 첫 화면을 그리기 전에 크기를 재서, 종이 없이 글자만 먼저 보이는 순간을 없앤다. */
function useSize() {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const update = (width: number, height: number) =>
    setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
  useLayoutEffect(() => ref.current?.measure((_x, _y, width, height) => update(width, height)), []);
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => update(layout.width, layout.height);
  return { ...size, view: { ref, onLayout } };
}

/** 연필로 테두리를 그린 상자. */
export function SketchBox({ children, fill = 'white', line = INK, lineWidth = 1.8, radius = 18, style }: BoxProps) {
  const { width, height, view } = useSize();
  const paths = useMemo(
    () =>
      width && height
        ? [wobblyBox(width, height, radius, width * 7 + height * 13, 2.6), wobblyBox(width, height, radius, width * 3 + height * 29, 3.4)]
        : null,
    [width, height, radius],
  );
  return (
    <View {...view} style={style}>
      {paths ? (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path d={paths[0]} fill={fill} />
          <Path d={paths[1]} fill="none" stroke={line} strokeWidth={lineWidth * 0.5} strokeOpacity={0.35} />
          <Path d={paths[0]} fill="none" stroke={line} strokeWidth={lineWidth} strokeLinejoin="round" />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}

/** 점선 모눈이 찍힌 스케치북 종이. */
export function Paper() {
  const { width, height } = useWindowDimensions();
  const dots = useMemo(() => {
    // 길이가 0인 둥근 선은 점으로 그려진다.
    let d = '';
    for (let y = 14; y < height; y += 24) for (let x = 14; x < width; x += 24) d += `M${x} ${y}h0.01`;
    return d;
  }, [width, height]);
  return (
    <Svg width={width} height={height} style={[StyleSheet.absoluteFill, { backgroundColor: PAPER }]} pointerEvents="none">
      <Path d={dots} stroke={DOT} strokeWidth={2.2} strokeLinecap="round" />
    </Svg>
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
    <Svg width={width} height={SPIRAL_HEIGHT * scale} pointerEvents="none">
      {ringXs(width / scale).map((x) => (
        <G key={x} transform={`scale(${scale}) translate(${x} 0)`}>
          <Circle cx={0} cy={22} r={4} fill={INK} fillOpacity={0.75} />
          <Path d={RING} fill="none" stroke={RING_COLOR} strokeWidth={2.4} strokeLinecap="round" />
        </G>
      ))}
    </Svg>
  );
}

/** 스케치북 왼쪽의 스프링. 폭은 SPIRAL_HEIGHT다. */
export function SideSpiral({ height }: { height: number }) {
  return (
    <Svg width={SPIRAL_HEIGHT} height={height} pointerEvents="none">
      {ringXs(height).map((y) => (
        <G key={y} transform={`translate(0 ${y}) rotate(-90)`}>
          <Circle cx={0} cy={22} r={4} fill={INK} fillOpacity={0.75} />
          <Path d={RING} fill="none" stroke={RING_COLOR} strokeWidth={2.4} strokeLinecap="round" />
        </G>
      ))}
    </Svg>
  );
}

/** 스프링이 달린 스케치북 한 장. 그림을 그리거나 보여 주는 곳은 모두 이것을 쓴다. */
export function SketchPage({ children, scale = 1, style }: PropsWithChildren<{ scale?: number; style?: StyleProp<ViewStyle> }>) {
  const { width, view } = useSize();
  return (
    <SketchBox radius={12 * scale} lineWidth={scale < 1 ? 1.4 : 1.8} style={{ padding: 6 * scale, paddingTop: 2 }}>
      <View {...view} style={{ height: SPIRAL_HEIGHT * scale }}>
        {width ? <Spiral width={width} scale={scale} /> : null}
      </View>
      <View style={style}>{children}</View>
    </SketchBox>
  );
}

export const DOODLES = {
  star: 'M20 4 L25 15 L37 16 L28 24 L31 36 L20 30 L10 36 L12 24 L3 16 L15 15 Z',
  heart: 'M20 35 C2 22 3 7 13 7 C18 7 20 12 20 14 C21 11 24 6 29 7 C39 9 36 23 20 35 Z',
  cloud: 'M10 30 C1 30 2 19 10 19 C10 9 24 7 26 16 C36 13 40 29 30 30 Z',
  pencil: 'M7 33 L9 24 L28 5 L35 12 L16 31 Z M9 24 L16 31 M24 9 L31 16',
  thumb: 'M14 18 L20 5 C24 4 26 7 25 11 L24 16 L33 16 C36 17 36 20 34 22 C36 24 35 27 33 28 C34 31 32 33 30 33 C30 35 28 36 26 36 L18 36 L14 34 Z M5 18 L14 18 L14 35 L5 35 Z',
  bubble: 'M20 6 C31 6 37 12 37 19 C37 27 30 32 20 32 C18 32 16 32 14 31 L6 36 L8 28 C5 26 3 23 3 19 C3 12 9 6 20 6 Z',
  house: 'M4 20 L20 6 L36 20 M9 16 L9 35 L31 35 L31 16 M17 35 L17 25 L23 25 L23 35',
  book: 'M7 9 L33 9 L33 36 L7 36 Z M13 5 L13 13 M20 5 L20 13 M27 5 L27 13 M13 21 L27 21 M13 28 L22 28',
  face: 'M20 5 C29 5 35 12 35 20 C35 29 29 35 20 35 C11 35 5 29 5 20 C5 11 11 5 20 5 Z M14 15 L14 18 M26 15 L26 18 M13 24 C16 29 24 29 27 24',
  horn: 'M5 16 L14 16 L31 7 L31 33 L14 24 L5 24 Z M11 24 L14 34 L19 34 L17 26 M35 17 L35 23',
  gear: 'M17.0 8.9 L17.3 4.2 L22.7 4.2 L23.0 8.9 L25.8 10.1 L29.2 6.9 L33.1 10.8 L29.9 14.2 L31.1 17.0 L35.8 17.3 L35.8 22.7 L31.1 23.0 L29.9 25.8 L33.1 29.2 L29.2 33.1 L25.8 29.9 L23.0 31.1 L22.7 35.8 L17.3 35.8 L17.0 31.1 L14.2 29.9 L10.8 33.1 L6.9 29.2 L10.1 25.8 L8.9 23.0 L4.2 22.7 L4.2 17.3 L8.9 17.0 L10.1 14.2 L6.9 10.8 L10.8 6.9 L14.2 10.1 Z M20 15 C23 15 25 17 25 20 C25 23 23 25 20 25 C17 25 15 23 15 20 C15 17 17 15 20 15 Z',
  plus: 'M20 8 L20 32 M8 20 L32 20',
  wave: 'M3 22 C8 10 12 10 15 21 C18 32 22 32 25 21 C28 10 32 11 37 20',
} as const;

export function Doodle({ name, fill, size = 40, style }: { name: keyof typeof DOODLES; fill?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" style={style} pointerEvents="none">
      {fill ? <Path d={DOODLES[name]} fill={fill} transform="translate(1.5 1.5)" /> : null}
      <Path d={DOODLES[name]} fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** 크레용으로 여러 번 문지른 밑줄. */
export function Crayon({ width, color }: { width: number; color: string }) {
  const w = width;
  return (
    <Svg width={w} height={24} pointerEvents="none">
      <Path
        d={`M 8 12 C ${w * 0.3} 6 ${w * 0.7} 7 ${w - 10} 9 C ${w * 0.7} 12 ${w * 0.3} 13 14 17 C ${w * 0.4} 15 ${w * 0.7} 16 ${w - 24} 17`}
        fill="none"
        stroke={color}
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
