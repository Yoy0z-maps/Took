import { Canvas, Path, Skia, usePathValue } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { CANVAS_SIZE, trace, type Stroke } from './strokes';

interface Props {
  size: number;
  color: string;
  width: number;
  strokes: Stroke[];
  onStroke: (points: number[]) => void;
}

interface LiveStroke {
  id: number;
  points: number[];
}

/**
 * 그리는 중인 선은 UI 스레드에서만 다뤄 손가락을 바로 따라오게 하고, 손을 떼면 목록에 넘긴다.
 * 넘긴 선이 화면에 나타나기 전에 다음 선을 시작할 수 있으므로 번호로 구별한다.
 */
export function DrawingCanvas({ size, color, width, strokes, onStroke }: Props) {
  const scale = size / CANVAS_SIZE;
  const live = useSharedValue<LiveStroke[]>([]);
  const nextId = useSharedValue(1);
  const committedId = useRef(0);
  const livePath = usePathValue((builder) => {
    'worklet';
    for (const stroke of live.value) trace(builder, stroke.points, scale);
  });
  const paths = useMemo(
    () =>
      strokes.map((stroke) => {
        const builder = Skia.PathBuilder.Make();
        trace(builder, stroke.points, scale);
        return builder.build();
      }),
    [strokes, scale],
  );

  const commit = (id: number, points: number[]) => {
    committedId.current = id;
    onStroke(points);
  };

  // 넘긴 선이 목록에 그려진 다음에 지워야 깜빡이지 않는다.
  useEffect(() => {
    scheduleOnUI((done: number) => {
      'worklet';
      live.value = live.value.filter((stroke) => stroke.id > done);
    }, committedId.current);
  }, [strokes, live]);

  const extend = (x: number, y: number) => {
    'worklet';
    const last = live.value.length - 1;
    live.value = live.value.map((stroke, i) =>
      i === last ? { ...stroke, points: [...stroke.points, x / scale, y / scale] } : stroke,
    );
  };

  const gesture = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      'worklet';
      live.value = [...live.value, { id: nextId.value, points: [e.x / scale, e.y / scale] }];
      nextId.value += 1;
    },
    // 첫 움직임은 onUpdate가 아니라 onActivate로 온다.
    onActivate: (e) => {
      'worklet';
      extend(e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      extend(e.x, e.y);
    },
    onFinalize: (e) => {
      'worklet';
      if (!live.value.length) return;
      extend(e.x, e.y);
      const stroke = live.value[live.value.length - 1];
      scheduleOnRN(commit, stroke.id, stroke.points);
    },
  });

  return (
    <GestureDetector gesture={gesture}>
      <Canvas style={[styles.canvas, { width: size, height: size }]}>
        {strokes.map((stroke, i) => (
          <Path
            key={i}
            path={paths[i]}
            style="stroke"
            strokeCap="round"
            strokeJoin="round"
            strokeWidth={stroke.width * scale}
            color={stroke.color}
          />
        ))}
        <Path
          path={livePath}
          style="stroke"
          strokeCap="round"
          strokeJoin="round"
          strokeWidth={width * scale}
          color={color}
        />
      </Canvas>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  canvas: { backgroundColor: 'white', borderRadius: 20, overflow: 'hidden' },
});
