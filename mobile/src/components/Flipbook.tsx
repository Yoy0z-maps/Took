import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SketchBox, SPIRAL_HEIGHT, Spiral } from '@/components/sketch';
import { t } from '@/i18n';
import { HAND, INK, SOFT } from '@/theme';

/** 종이가 스프링을 넘어가는 각도. 뒤로 다 넘어가기 직전에 사라진다. */
const OVER = 165;
const DURATION = 650;

interface Props {
  size: number;
  pages: { label: string; content: ReactNode }[];
}

/** 위쪽 스프링을 축으로 한 장씩 넘기는 스케치북. 누르거나 옆으로 밀어 넘긴다. */
export function Flipbook({ size, pages }: Props) {
  const [index, setIndex] = useState(0);
  // 1.4는 첫 장이 다 넘어가고 둘째 장이 40% 넘어간 상태다.
  const turned = useSharedValue(0);
  const last = pages.length - 1;
  const height = size + 52;

  const go = (to: number) => {
    if (to < 0 || to > last) return;
    setIndex(to);
    turned.value = withTiming(to, { duration: DURATION, easing: Easing.inOut(Easing.quad) });
  };
  const next = () => go(index + 1);
  const back = () => go(index - 1);

  // 위아래로 미는 동작은 화면 스크롤에 양보한다.
  const swipe = usePanGesture({
    activeOffsetX: [-16, 16],
    failOffsetY: [-12, 12],
    onDeactivate: (e) => {
      'worklet';
      if (e.translationX < -30) scheduleOnRN(next);
      else if (e.translationX > 30) scheduleOnRN(back);
    },
  });
  // Pressable은 빠르게 튕긴 것도 누른 것으로 보고 앞으로 넘긴다.
  const tap = useTapGesture({
    maxDistance: 12,
    onActivate: () => {
      'worklet';
      scheduleOnRN(next);
    },
  });
  const turn = useCompetingGestures(swipe, tap);

  return (
    <View style={styles.book}>
      <GestureDetector gesture={turn}>
        <View style={{ width: size, height }}>
          <View style={[styles.under, { top: 7, left: 5, right: -3 }]}>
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
            <Spiral width={size - 12} />
          </View>
        </View>
      </GestureDetector>
      <View style={styles.controls}>
        <Turn label={t.book.back} disabled={index === 0} onPress={back} />
        <Text style={styles.count} accessibilityLabel={t.book.page(index + 1, pages.length)}>{`${index + 1} / ${pages.length}`}</Text>
        {index === last ? (
          <Turn label={t.book.restart} onPress={() => go(0)} />
        ) : (
          <Turn label={t.book.next} onPress={next} />
        )}
      </View>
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
      transform: [{ perspective: 1400 }, { rotateX: `${t * OVER}deg` }],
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

function Turn({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [disabled && { opacity: 0.3 }, pressed && { opacity: 0.6 }]}
    >
      <SketchBox lineWidth={1.5} radius={16} style={styles.turn}>
        <Text style={styles.turnText}>{label}</Text>
      </SketchBox>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // 넘어가는 종이가 아래 내용에 가리지 않게 하고, 스프링 위로 넘어갈 자리를 둔다.
  book: { zIndex: 1, gap: 18, marginTop: 28 },
  under: { position: 'absolute', bottom: -5 },
  sheet: { transformOrigin: 'top' },
  rings: { position: 'absolute', top: 2, left: 6 },
  inner: { flex: 1, paddingTop: SPIRAL_HEIGHT + 4, paddingHorizontal: 12, paddingBottom: 12, gap: 4 },
  label: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: SOFT },
  content: { flex: 1, justifyContent: 'center' },
  shade: { backgroundColor: INK, borderRadius: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontFamily: HAND, fontSize: 19, color: SOFT },
  turn: { minHeight: 44, paddingHorizontal: 18, justifyContent: 'center' },
  turnText: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 19, color: INK },
});
