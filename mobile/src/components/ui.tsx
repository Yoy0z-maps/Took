import type { PropsWithChildren, ReactNode } from 'react';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { fullUrl } from '@/lib/api';
import { useSession } from '@/lib/session';

export const INK = '#2B2118';
export const PAPER = '#FFF4DC';
export const RED = '#E4572E';
const SOFT = '#7A6A52';

interface ScreenProps extends PropsWithChildren {
  onRefresh?: () => void;
  refreshing?: boolean;
}

export function Screen({ children, onRefresh, refreshing = false }: ScreenProps) {
  return (
    <ScrollView
      style={styles.screen}
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      refreshControl={onRefresh && <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {children}
    </ScrollView>
  );
}

export const Title = ({ children }: PropsWithChildren) => <Text style={styles.title}>{children}</Text>;
export const Body = ({ children }: PropsWithChildren) => <Text style={styles.body}>{children}</Text>;
export const Note = ({ children }: PropsWithChildren) => <Text style={styles.note}>{children}</Text>;
export const Card = ({ children }: PropsWithChildren) => <View style={styles.card}>{children}</View>;

export function Problem({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <View style={styles.problem} accessibilityRole="alert">
      <Text style={styles.problemText}>{error.message}</Text>
      {onRetry ? <Button label="다시 시도" kind="plain" onPress={onRetry} /> : null}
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

export function Button({ label, onPress, kind = 'main', disabled = false }: ButtonProps) {
  const color = kind === 'plain' ? INK : 'white';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[kind],
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.7 },
      ]}
    >
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

export const Field = (props: TextInputProps) => (
  <TextInput placeholderTextColor="#A8987C" style={styles.field} {...props} />
);

export function Row({ title, detail, onPress }: { title: string; detail?: ReactNode; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.rowTitle}>{title}</Text>
      {detail ? <Text style={styles.note}>{detail}</Text> : null}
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
  content: { padding: 16, paddingBottom: 48, gap: 14 },
  title: { fontSize: 26, fontWeight: '800', color: INK },
  body: { fontSize: 17, lineHeight: 25, color: INK },
  note: { fontSize: 14, lineHeight: 20, color: SOFT },
  card: { backgroundColor: 'white', borderRadius: 20, padding: 16, gap: 8 },
  rowTitle: { fontSize: 18, fontWeight: '700', color: INK },
  problem: { backgroundColor: '#FBDDD3', borderRadius: 16, padding: 14, gap: 10 },
  problemText: { color: '#8A2A10', fontSize: 15 },
  loading: { flex: 1, minHeight: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: PAPER },
  button: { minHeight: 50, borderRadius: 25, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  main: { backgroundColor: INK },
  nudge: { backgroundColor: RED },
  plain: { backgroundColor: 'white', borderWidth: 1.5, borderColor: '#E8D9B5' },
  buttonText: { fontSize: 16, fontWeight: '700' },
  field: { backgroundColor: 'white', borderWidth: 1.5, borderColor: '#E8D9B5', borderRadius: 16, minHeight: 52, paddingHorizontal: 16, fontSize: 17, color: INK },
  drawing: { width: '100%', aspectRatio: 1, borderRadius: 20, backgroundColor: 'white' },
});
