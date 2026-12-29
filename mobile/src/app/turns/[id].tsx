import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { SketchPage } from '@/components/sketch';
import { Body, Button, Card, Drawing, Field, Loading, Note, Problem, Screen, Title, useAction } from '@/components/ui';
import { DrawingPad } from '@/drawing/DrawingPad';
import { renderPng, type Stroke } from '@/drawing/strokes';
import { api, type Role, type Submitted, type TurnInput } from '@/lib/api';
import { refreshWidget } from '@/lib/widgetSync';

const TASK: Record<Role, string> = {
  HINT: '제시어를 그대로 쓰지 말고 다른 말로 알려 주세요.',
  DRAW: '그림으로 그려 주세요.',
  DESCRIBE: '무슨 그림인지 글로 적어 주세요.',
  GUESS: '처음 제시어가 무엇이었을까요?',
};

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
      {input.drawing_url ? (
        <SketchPage style={styles.page}>
          <Note>앞 사람이 그린 그림</Note>
          <Drawing path={input.drawing_url} label="앞 사람이 그린 그림" />
          <Body>{TASK[input.role]}</Body>
        </SketchPage>
      ) : (
        <Card>
          <Note>{input.kind === 'PROMPT' ? '오늘의 제시어' : '앞 사람이 적은 글'}</Note>
          <Title>{input.text}</Title>
          <Body>{TASK[input.role]}</Body>
        </Card>
      )}
      {drawing ? (
        <DrawingPad strokes={draft.strokes} onChange={(update) => setDraft((d) => ({ ...d, strokes: update(d.strokes) }))} />
      ) : (
        <Field
          value={draft.text}
          onChangeText={(text) => setDraft((d) => ({ ...d, text }))}
          maxLength={input.role === 'GUESS' ? 40 : 80}
          placeholder={input.role === 'GUESS' ? '정답' : '여기에 적어 주세요'}
        />
      )}
      <Problem error={submit.error} />
      <Button label={submit.busy ? '보내는 중…' : '보내기'} disabled={submit.busy || empty} onPress={send} />
      <Note>보내면 고칠 수 없어요.</Note>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { paddingHorizontal: 10, paddingBottom: 10, gap: 4 } });
