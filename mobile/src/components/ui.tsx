import type { PropsWithChildren, ReactNode } from 'react';
import { useEffect, useState, type ComponentRef, type Ref } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { Paper, SketchBox } from '@/components/sketch';
import { t } from '@/i18n';
import { fullUrl } from '@/lib/api';
import { useSession } from '@/lib/session';
import { CRAYON, HAND, INK, PAPER, RED, SOFT } from '@/theme';

interface ScreenProps extends PropsWithChildren {
  onRefresh?: () => void;
  refreshing?: boolean;
}

/** Android에서 키보드가 가리는 높이. 이만큼 줄이면 스크롤이 알아서 입력칸을 보여 준다. iOS는 ScrollView가 처리한다. */
function useKeyboardSpace() {
  const [space, setSpace] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setSpace(Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY)));
    const hide = Keyboard.addListener('keyboardDidHide', () => setSpace(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return space;
}

export function Screen({ children, onRefresh, refreshing = false }: ScreenProps) {
  const keyboard = useKeyboardSpace();
  return (
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <Paper />
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        refreshControl={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {children}
      </ScrollView>
    </View>
  );
}

export const Title = ({ children }: PropsWithChildren) => <Text lineBreakStrategyIOS="hangul-word" style={styles.title}>{children}</Text>;
export const Body = ({ children, center = false }: PropsWithChildren<{ center?: boolean }>) => (
  <Text lineBreakStrategyIOS="hangul-word" style={[styles.body, center && { textAlign: 'center' }]}>{children}</Text>
);
export const Note = ({ children }: PropsWithChildren) => <Text lineBreakStrategyIOS="hangul-word" style={styles.note}>{children}</Text>;
export const Card = ({ children }: PropsWithChildren) => <SketchBox style={styles.card}>{children}</SketchBox>;

export function Problem({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <View style={styles.problem} accessibilityRole="alert">
      <Text style={styles.problemText}>{error.message}</Text>
      {onRetry ? <Button label={t.common.retry} kind="plain" onPress={onRetry} /> : null}
    </View>
  );
}

export const Loading = () => (
  <View style={styles.loading}>
    <ActivityIndicator color={INK} />
  </View>
);

interface ButtonProps {
  label: string;
  onPress: () => unknown;
  kind?: 'main' | 'nudge' | 'plain';
  disabled?: boolean;
}

const FILL = { main: CRAYON.yellow, nudge: RED, plain: 'white' };

export function Button({ label, onPress, kind = 'main', disabled = false }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [disabled && { opacity: 0.4 }, pressed && styles.pressed]}
    >
      <SketchBox fill={FILL[kind]} radius={24} style={styles.button}>
        <Text style={[styles.buttonText, kind === 'nudge' && { color: 'white' }]}>{label}</Text>
      </SketchBox>
    </Pressable>
  );
}

/** 덜 쓰는 동작은 글자만 보여 준다. */
export function TextButton({ label, onPress, disabled = false }: { label: string; onPress: () => unknown; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, (pressed || disabled) && styles.pressed]}
    >
      <Text style={styles.textButtonText}>{label}</Text>
    </Pressable>
  );
}

export const Field = (props: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) => (
  <SketchBox lineWidth={1.4} radius={14}>
    <TextInput placeholderTextColor="#BDB2A3" style={styles.field} {...props} />
  </SketchBox>
);

export function Row({ title, detail, onPress }: { title: string; detail?: ReactNode; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => pressed && styles.pressed}>
      <SketchBox style={styles.card}>
        <Text style={styles.rowTitle}>{title}</Text>
        {typeof detail === 'string' ? <Text style={styles.note}>{detail}</Text> : detail}
      </SketchBox>
    </Pressable>
  );
}

/** 로그인한 사람만 볼 수 있는 그림. */
export function Drawing({ path, label }: { path: string; label: string }) {
  const { token } = useSession();
  return (
    <Image
      accessibilityLabel={label}
      source={{ uri: fullUrl(path), headers: { Authorization: `Bearer ${token}` } }}
      // 여러 장을 작게 늘어놓아도 메모리를 적게 쓰도록 Android가 보이는 크기로 읽게 한다.
      resizeMethod="resize"
      style={styles.drawing}
    />
  );
}

/** 버튼 동작의 진행 상태와 오류를 관리한다. 끝나기 전에 다시 누르면 무시한다. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAPER },
  content: { padding: 18, paddingTop: 8, paddingBottom: 48, gap: 14 },
  title: { fontFamily: HAND, letterSpacing: -1.4, fontSize: 32, lineHeight: 38, color: INK },
  body: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 20, lineHeight: 27, color: INK },
  note: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 17, lineHeight: 23, color: SOFT },
  card: { paddingHorizontal: 18, paddingVertical: 14, gap: 6 },
  rowTitle: { fontFamily: HAND, letterSpacing: -1.1, fontSize: 24, lineHeight: 30, color: INK },
  pressed: { opacity: 0.7, transform: [{ translateY: 2 }] },
  problem: { backgroundColor: '#FFE3DB', borderRadius: 16, padding: 14, gap: 10 },
  problemText: { fontFamily: HAND, letterSpacing: -0.8, color: '#9C3518', fontSize: 18 },
  loading: { flex: 1, minHeight: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: PAPER },
  button: { minHeight: 54, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: HAND, letterSpacing: -1.0, fontSize: 22, color: INK },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  textButtonText: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: SOFT, textDecorationLine: 'underline' },
  field: { minHeight: 52, paddingHorizontal: 16, fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  drawing: { width: '100%', aspectRatio: 1, borderRadius: 14, backgroundColor: 'white' },
});
