import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SideSpiral, SketchBox, SPIRAL_HEIGHT } from '@/components/sketch';
import { t } from '@/i18n';
import { HAND, INK, SOFT } from '@/theme';

/** 종이가 스프링을 넘어가는 각도. 뒤로 다 넘어가기 직전에 사라진다. */
const OVER = 165;
const EASE = Easing.inOut(Easing.quad);

interface Props {
  size: number;
  pages: { label: string; content: ReactNode }[];
  /** 다른 장으로 넘어갔을 때. */
  onTurn?: (page: number) => void;
}

/** 왼쪽 스프링을 축으로 한 장씩 넘기는 스케치북. 옆으로 밀면 종이가 손가락을 따라오고, 누르면 다음 장으로 넘어간다. */
export function Flipbook({ size, pages, onTurn }: Props) {
  const [index, setIndex] = useState(0);
  // 한 번이라도 넘겨 본 사람에게는 넘기는 방법을 더 알려 주지 않는다.
  const [learned, setLearned] = useState(false);
  // 1.4는 첫 장이 다 넘어가고 둘째 장이 40% 넘어간 상태다.
  const turned = useSharedValue(0);
  const grabbed = useSharedValue(0);
  const last = pages.length - 1;

  // 첫 장을 살짝 들었다 놓아 옆으로 넘길 수 있다는 것을 보여 준다.
  useEffect(() => {
    if (last < 1) return;
    const lift = withSequence(withTiming(0.16, { duration: 450, easing: EASE }), withTiming(0, { duration: 450, easing: EASE }));
    turned.value = withDelay(700, withRepeat(lift, 2));
  }, [last, turned]);

  const go = (to: number, duration = 650) => {
    const page = Math.min(last, Math.max(0, to));
    if (page !== index) setLearned(true);
    setIndex(page);
    onTurn?.(page);
    turned.value = withTiming(page, { duration, easing: duration < 650 ? Easing.out(Easing.quad) : EASE });
  };

  // 위아래로 미는 동작은 화면 스크롤에 양보한다.
  const swipe = usePanGesture({
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onActivate: () => {
      'worklet';
      grabbed.value = turned.value;
    },
    onUpdate: (e) => {
      'worklet';
      const to = grabbed.value - e.translationX / size;
      turned.value = Math.min(last, index + 1, Math.max(0, index - 1, to));
    },
    onDeactivate: (e) => {
      'worklet';
      // 짧고 빠르게 튕기면 움직인 거리가 거의 없으므로 속도까지 본다.
      const moved = e.translationX + e.velocityX * 0.1;
      const step = moved < -40 ? 1 : moved > 40 ? -1 : 0;
      scheduleOnRN(go, index + step, 350);
    },
  });
  // Pressable은 빠르게 튕긴 것도 누른 것으로 보고 앞으로 넘긴다.
  const tap = useTapGesture({
    maxDistance: 10,
    onActivate: () => {
      'worklet';
      scheduleOnRN(go, index + 1);
    },
  });
  const turn = useCompetingGestures(swipe, tap);

  return (
    <View style={styles.book}>
      <GestureDetector gesture={turn}>
        <View style={{ width: size, height: size + 8 }}>
          <View style={styles.under}>
            <SketchBox radius={12} lineWidth={1.2} style={StyleSheet.absoluteFill} />
          </View>
          {/* 한 겹으로 묶어야 앞으로 솟은 종이가 스프링을 가리지 않는다. */}
          <View collapsable={false} style={StyleSheet.absoluteFill}>
            {pages.map((page, i) => (
              <Sheet key={i} turned={turned} position={i} order={pages.length - i} current={i === index}>
                <View style={styles.inner}>
                  <Text style={styles.label}>{page.label}</Text>
                  <View style={styles.content}>{page.content}</View>
                </View>
              </Sheet>
            ))}
          </View>
          <View pointerEvents="none" style={styles.rings}>
            <SideSpiral height={size - 4} />
          </View>
        </View>
      </GestureDetector>
      {last > 0 ? (
        <>
          <Dots index={index} count={pages.length} onTurn={go} />
          {learned ? null : <Text style={styles.hint}>{`←  ${t.book.hint}  →`}</Text>}
        </>
      ) : null}
    </View>
  );
}

/** 몇 번째 장인지 보여 주는 점. 화면 낭독기에서는 위아래로 쓸어 장을 넘긴다. */
function Dots({ index, count, onTurn }: { index: number; count: number; onTurn: (to: number) => void }) {
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t.book.page(index + 1, count)}
      accessibilityHint={t.book.hint}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e: AccessibilityActionEvent) => onTurn(index + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      style={styles.dots}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[styles.dot, i === index && styles.dotNow]} />
      ))}
    </View>
  );
}

interface SheetProps {
  turned: SharedValue<number>;
  position: number;
  order: number;
  current: boolean;
  children: ReactNode;
}

function Sheet({ turned, position, order, current, children }: SheetProps) {
  const sheet = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, turned.value - position));
    return {
      opacity: interpolate(t, [0, 0.8, 1], [1, 1, 0]),
      transform: [{ perspective: 1400 }, { rotateY: `${-t * OVER}deg` }],
    };
  });
  // 반쯤 넘어가면 그림 대신 종이 뒷면이 보인다.
  const back = useAnimatedStyle(() => ({ opacity: (turned.value - position) * OVER > 90 ? 1 : 0 }));
  const shade = useAnimatedStyle(() => {
    const t = Math.min(1, Math.max(0, turned.value - position));
    return { opacity: Math.sin(t * Math.PI) * 0.1 };
  });
  return (
    <Animated.View
      accessibilityElementsHidden={!current}
      importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, styles.sheet, { zIndex: order }, sheet]}
    >
      <SketchBox radius={12} style={StyleSheet.absoluteFill}>
        {children}
      </SketchBox>
      <Animated.View style={[StyleSheet.absoluteFill, back]}>
        <SketchBox radius={12} fill="#FBF6EA" style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.shade, shade]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // 넘어가는 종이가 아래 내용에 가리지 않게 한다.
  book: { zIndex: 1, gap: 12, marginBottom: 4 },
  under: { position: 'absolute', top: 5, bottom: -5, left: 7, right: -4 },
  sheet: { transformOrigin: 'left' },
  rings: { position: 'absolute', left: 2, top: 6 },
  inner: { flex: 1, paddingLeft: SPIRAL_HEIGHT + 4, paddingRight: 12, paddingVertical: 10, gap: 4 },
  label: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: SOFT },
  content: { flex: 1, justifyContent: 'center' },
  shade: { backgroundColor: INK, borderRadius: 12 },
  dots: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 20, marginTop: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: INK, opacity: 0.22 },
  dotNow: { width: 10, height: 10, borderRadius: 5, opacity: 1 },
  hint: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, lineHeight: 24, color: SOFT, textAlign: 'center' },
});
