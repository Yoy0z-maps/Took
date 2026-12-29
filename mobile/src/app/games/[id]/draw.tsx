import { router, Stack, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text } from 'react-native';
import { SketchBox } from '@/components/sketch';
import { Button, Card, Loading, Note, Problem, Screen, Title } from '@/components/ui';
import { DrawingPad } from '@/drawing/DrawingPad';
import { renderPng, type Stroke } from '@/drawing/strokes';
import { api, ApiError } from '@/lib/api';
import { GAMES, type GameView } from '@/lib/games';
import { CRAYON, HAND, INK, RED } from '@/theme';

type Phase = 'before' | 'count' | 'drawing' | 'sending' | 'failed';

/** 시간이 끝난 순간 긋고 있던 선이 목록에 들어올 때까지 기다리는 시간. */
const LAST_STROKE_MS = 200;

function readDraft(key: string): Stroke[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]') as Stroke[];
  } catch {
    return [];
  }
}

/** 시작을 누르면 3초를 센 뒤 정해진 시간만 그리고, 끝나면 저절로 보낸다. */
export default function DrawScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const draftKey = `game-draft-${id}`;
  const [game, setGame] = useState<GameView | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [phase, setPhase] = useState<Phase>('before');
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [starting, setStarting] = useState(false);
  const latest = useRef<Stroke[]>([]);
  const [times, setTimes] = useState({ from: 0, until: 0 });

  const change = (update: (all: Stroke[]) => Stroke[]) => {
    latest.current = update(latest.current);
    setStrokes(latest.current);
    localStorage.setItem(draftKey, JSON.stringify(latest.current));
  };

  const leave = useCallback(() => {
    localStorage.removeItem(draftKey);
    setPhase('before');
    router.dismissTo({ pathname: '/games/[id]', params: { id } });
  }, [draftKey, id]);

  const submit = useCallback(
    async (mode: GameView['mode']) => {
      setPhase('sending');
      setError(null);
      await new Promise((done) => setTimeout(done, LAST_STROKE_MS));
      const drawn = latest.current;
      try {
        if (!drawn.length) await api.skipGame(id);
        else if (mode === 'CHALLENGE') await api.submitGameStrokes(id, drawn);
        else await api.submitGameDrawing(id, renderPng(drawn));
        leave();
      } catch (e) {
        // 서버가 받지 않는다고 답했으면 다시 보내도 같으므로 게임 화면에서 상태를 보여 준다.
        if (e instanceof ApiError && ['ALREADY_SUBMITTED', 'TIME_OVER', 'TURN_NOT_ACTIVE', 'NOTHING_TO_SKIP'].includes(e.code)) return leave();
        setError(e as Error);
        setPhase('failed');
      }
    },
    [id, leave],
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const view = await api.game(id);
      if (view.me?.status !== 'ACTIVE' || view.status !== 'OPEN') return leave();
      setGame(view);
      if (!view.me.started) return;
      // 그리다가 앱이 꺼졌다. 남은 시간만 이어 그리고, 없으면 그린 데까지 보낸다.
      latest.current = readDraft(draftKey);
      setStrokes(latest.current);
      setTimes({ from: Date.now(), until: Date.now() + (view.me.draw_ms_left ?? 0) });
      setPhase('drawing');
    } catch (e) {
      setError(e as Error);
    }
  }, [id, draftKey, leave]);
  useEffect(() => {
    load();
  }, [load]);

  const start = async () => {
    if (!game || starting) return;
    setStarting(true);
    setError(null);
    try {
      const { draw_ms_left } = await api.startGame(id);
      const from = Date.now() + 3000;
      setTimes({ from, until: from + draw_ms_left });
      setPhase('count');
    } catch (e) {
      setError(e as Error);
    } finally {
      setStarting(false);
    }
  };

  const mode = game?.mode;
  useEffect(() => {
    if (!mode || (phase !== 'count' && phase !== 'drawing')) return;
    const next = phase === 'count' ? times.from : times.until;
    const timer = setTimeout(() => (phase === 'count' ? setPhase('drawing') : submit(mode)), Math.max(0, next - Date.now()));
    // 그리다가 앱을 나가면 거기까지 보낸다. 나가서 자료를 찾거나 시간을 멈출 수 없다.
    const subscription = AppState.addEventListener('change', (s) => {
      if (s === 'background' && phase === 'drawing' && latest.current.length) submit(mode);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [mode, phase, times, submit]);

  usePreventRemove(phase === 'count' || phase === 'drawing' || phase === 'sending', () => {});

  if (!game) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={load} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const liar = game.me?.role === 'LIAR';
  const challenge = game.mode === 'CHALLENGE';
  const locked = phase !== 'drawing';
  return (
    <Screen>
      <Stack.Screen options={{ title: GAMES[game.mode].name, headerBackVisible: phase === 'before' || phase === 'failed' }} />
      <Card>
        <Note>{liar ? '쉿, 네가 라이어야! 힌트만 줄게요' : `오늘의 제시어 · ${game.category}`}</Note>
        <Title>{liar ? game.liar_hint : game.keyword}</Title>
        <Note>{challenge ? '색을 먼저 고르고 시작해요.' : liar ? '제시어를 아는 척 그려 보세요. 글자는 쓰지 않아요.' : '시간이 끝나면 저절로 보내져요. 글자는 쓰지 않아요.'}</Note>
      </Card>
      {/* 시작 버튼이 그 자리에서 시계로 바뀌어, 시작할 때 그림판이 움직이지 않는다. */}
      {phase === 'before' ? (
        <Button label={`시작하기 (${game.draw_seconds}초)`} disabled={starting} onPress={start} />
      ) : phase === 'failed' ? (
        <Button label="아직 못 보냈어요. 다시 보내기" onPress={() => submit(game.mode)} />
      ) : (
        <Clock phase={phase} until={phase === 'count' ? times.from : times.until} precise={challenge} />
      )}
      <DrawingPad strokes={strokes} onChange={change} base={game.canvas ?? undefined} simple={challenge} locked={locked} />
      <Problem error={error} />
      {phase === 'drawing' && !challenge ? <Button label="다 그렸어요" kind="plain" disabled={!strokes.length} onPress={() => submit(game.mode)} /> : null}
      {phase === 'before' ? <Note>한 번 시작하면 멈추거나 다시 그릴 수 없어요.</Note> : null}
    </Screen>
  );
}

/** 시계만 따로 다시 그려, 그리는 동안 그림판이 계속 다시 그려지지 않게 한다. */
function Clock({ phase, until, precise }: { phase: 'count' | 'drawing' | 'sending'; until: number; precise: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), precise ? 50 : 200);
    return () => clearInterval(timer);
  }, [precise]);
  const left = Math.max(0, until - now);
  const seconds = Math.ceil(left / 1000);
  const hurry = phase === 'drawing' && left <= (precise ? 1500 : 10_000);
  const text = {
    count: `준비… ${Math.min(3, seconds)}`,
    drawing: precise ? (left / 1000).toFixed(1) : `${seconds}초`,
    sending: '끝! 보내는 중…',
  }[phase];
  return (
    <SketchBox fill={hurry ? RED : CRAYON.yellow} radius={24} style={styles.timer}>
      <Text style={[styles.timerText, hurry && { color: 'white' }]}>{text}</Text>
    </SketchBox>
  );
}

const styles = StyleSheet.create({
  timer: { minHeight: 54, alignItems: 'center', justifyContent: 'center' },
  timerText: { fontFamily: HAND, fontSize: 28, color: INK },
});
