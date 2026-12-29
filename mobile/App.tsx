import { File, Paths } from 'expo-file-system';
import { useLinkingURL } from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { DrawingCanvas } from './src/drawing/DrawingCanvas';
import { renderPng, type Stroke } from './src/drawing/strokes';
import { onNotificationOpened, registerForPush } from './src/push';
import type { WidgetResponse } from './src/widget/content';
import { updateWidget } from './src/widget/update';

// 그리기, 푸시, 홈 위젯이 기기에서 되는지 확인하는 화면. 실제 화면을 만들면 지운다.
const COLORS = ['#2B2118', '#E4572E', '#F3A712', '#4CAF50', '#2E86DE', '#FFFFFF'];
const WIDTHS = [10, 28, 64];

const sample = (state: WidgetResponse['state'], extra: Partial<WidgetResponse> = {}) => ({
  state,
  group_id: 'test',
  group_name: '우리',
  text: null,
  drawing_url: null,
  blurred: false,
  drawing_by: null,
  active_nickname: '지훈',
  nudge_available_at: null,
  next_open_at: null,
  ...extra,
});

function Chip({ label, onPress, on }: { label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export default function App() {
  const size = useWindowDimensions().width - 32;
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(WIDTHS[1]);
  const [message, setMessage] = useState('그림을 그려 보세요.');
  const url = useLinkingURL();

  useEffect(() => {
    if (url?.startsWith('took://groups/')) setMessage(`링크로 열림: ${url}`);
  }, [url]);
  useEffect(() => onNotificationOpened((opened) => setMessage(`알림으로 열림: ${opened}`)), []);

  const attempt = (work: () => string | Promise<string>) => async () => {
    try {
      setMessage(await work());
    } catch (e) {
      setMessage(`실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const save = attempt(() => {
    const started = Date.now();
    const png = renderPng(strokes);
    const file = new File(Paths.document, 'drawing.png');
    file.create({ overwrite: true });
    file.write(png);
    return `PNG ${Math.round(png.length / 1024)}KB, ${Date.now() - started}ms`;
  });

  return (
    <GestureHandlerRootView style={styles.screen}>
      <StatusBar style="dark" />
      <Text style={styles.message}>{message}</Text>
      <DrawingCanvas
        size={size}
        color={color}
        width={width}
        strokes={strokes}
        onStroke={(points) => setStrokes((all) => [...all, { color, width, points }])}
      />
      <View style={styles.row}>
        {COLORS.map((c) => (
          <Pressable
            key={c}
            accessibilityLabel={`색 ${c}`}
            accessibilityRole="button"
            onPress={() => setColor(c)}
            style={[styles.color, { backgroundColor: c }, c === color && styles.colorOn]}
          />
        ))}
      </View>
      <View style={styles.row}>
        {WIDTHS.map((w, i) => (
          <Chip key={w} label={['얇게', '보통', '굵게'][i]} on={w === width} onPress={() => setWidth(w)} />
        ))}
        <Chip label="되돌리기" onPress={() => setStrokes((all) => all.slice(0, -1))} />
        <Chip label="지우기" onPress={() => setStrokes([])} />
        <Chip label="저장" onPress={save} />
      </View>
      <View style={styles.row}>
        <Chip
          label="위젯: 제시어"
          onPress={attempt(() => {
            updateWidget(sample('PROMPT', { text: '졸린 사자' }), null);
            return '위젯에 제시어를 보냈어요.';
          })}
        />
        <Chip
          label="위젯: 흐린 그림"
          onPress={attempt(() => {
            updateWidget(sample('LATEST_DRAWING', { blurred: true }), renderPng(strokes, 6));
            return '위젯에 흐린 그림을 보냈어요.';
          })}
        />
        <Chip
          label="위젯: 완성"
          onPress={attempt(() => {
            updateWidget(sample('COMPLETED'), renderPng(strokes, 512));
            return '위젯에 완성된 그림을 보냈어요.';
          })}
        />
        <Chip
          label="푸시 등록"
          onPress={attempt(async () => {
            const token = await registerForPush();
            return token ? `푸시 토큰 받음 (${token.length}자)` : '알림 권한이 없어요.';
          })}
        />
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFF4DC', paddingTop: 72, paddingHorizontal: 16, gap: 14 },
  message: { fontSize: 15, color: '#2B2118' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  color: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#E8D9B5' },
  colorOn: { borderColor: '#2B2118', borderWidth: 4 },
  chip: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, backgroundColor: 'white' },
  chipOn: { backgroundColor: '#2B2118' },
  chipText: { color: '#2B2118', fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: 'white' },
});
