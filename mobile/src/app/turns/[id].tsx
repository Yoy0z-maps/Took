import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SketchPage } from '@/components/sketch';
import { Body, Button, Card, Drawing, Field, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { DrawingPad } from '@/drawing/DrawingPad';
import { renderPng, type Stroke } from '@/drawing/strokes';
import { t } from '@/i18n';
import { api, type Submitted, type TurnInput } from '@/lib/api';
import { openReport } from '@/lib/safety';
import { refreshWidget } from '@/lib/widgetSync';

interface Draft {
  text: string;
  strokes: Stroke[];
}

function readDraft(key: string): Draft {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '') as Draft;
  } catch {
    return { text: '', strokes: [] };
  }
}

export default function TurnScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [input, setInput] = useState<TurnInput | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [big, setBig] = useState(false);
  // 앱이 꺼져도 이어서 할 수 있게 쓰던 내용을 기기에 남긴다.
  const draftKey = `draft-${id}`;
  const [draft, setDraft] = useState(() => readDraft(draftKey));
  const submit = useAction();

  const load = useCallback(() => {
    setError(null);
    api.turnInput(id).then(setInput, setError);
  }, [id]);
  useEffect(load, [load]);

  useEffect(() => {
    if (draft.text || draft.strokes.length) localStorage.setItem(draftKey, JSON.stringify(draft));
    else localStorage.removeItem(draftKey);
  }, [draft, draftKey]);

  if (!input) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={load} />
      </Screen>
    ) : (
      <Loading />
    );
  }

  const drawing = input.role === 'DRAW';
  const empty = drawing ? !draft.strokes.length : !draft.text.trim();
  const send = () =>
    submit.run(async () => {
      const done: Submitted = drawing
        ? await api.submitDrawing(id, renderPng(draft.strokes))
        : await api.submitText(id, draft.text);
      localStorage.removeItem(draftKey);
      refreshWidget();
      if (done.round_status === 'COMPLETED') {
        router.replace({ pathname: '/rounds/[id]', params: { id: done.round_id } });
      } else router.back();
    });

  return (
    <Screen>
      {input.drawing_url && drawing && !big ? (
        // 그림판이 한 화면에 들어오도록 앞 그림을 작게 두고, 누르면 크게 보여 준다.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.turn.enlarge}
          onPress={() => setBig(true)}
          style={styles.row}
        >
          <View style={styles.small}>
            <SketchPage scale={0.5}>
              <Drawing path={input.drawing_url} label={t.turn.previous} />
            </SketchPage>
          </View>
          <View style={styles.task}>
            <Body>{t.turn.what}</Body>
            <Body>{t.turn.drawGuess}</Body>
            <Note>{t.turn.tapBigger}</Note>
          </View>
        </Pressable>
      ) : input.drawing_url ? (
        <Pressable disabled={!drawing} onPress={() => setBig(false)}>
          <SketchPage style={styles.page}>
            <Note>{drawing ? t.turn.tapSmaller : t.turn.previous}</Note>
            <Drawing path={input.drawing_url} label={t.turn.previous} />
            <Body>{drawing ? t.turn.whatDraw : t.turn.whatFirst}</Body>
          </SketchPage>
        </Pressable>
      ) : (
        <Card>
          <Note>{input.kind === 'PROMPT' ? t.turn.prompt : t.turn.previousText}</Note>
          <Title>{input.text}</Title>
          <Body>{t.turn.draw}</Body>
        </Card>
      )}
      {drawing ? (
        <DrawingPad strokes={draft.strokes} onChange={(update) => setDraft((d) => ({ ...d, strokes: update(d.strokes) }))} />
      ) : (
        <Field
          value={draft.text}
          onChangeText={(text) => setDraft((d) => ({ ...d, text }))}
          maxLength={40}
          placeholder={t.turn.answer}
        />
      )}
      <Problem error={submit.error} />
      <Button label={submit.busy ? t.turn.sending : t.turn.send} disabled={submit.busy || empty} onPress={send} />
      <Note>{t.turn.final}</Note>
      {input.drawing_id ? <TextButton label={t.safety.previous} onPress={() => openReport('TURN', input.drawing_id!)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 10, paddingBottom: 10, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  small: { width: 150 },
  task: { flex: 1, gap: 2 },
});
