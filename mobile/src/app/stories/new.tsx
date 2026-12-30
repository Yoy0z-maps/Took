import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { Decorator } from '@/components/Decorator';
import { StrokesImage } from '@/components/StrokesImage';
import { Button, Note, Problem, Screen, TextButton, useAction } from '@/components/ui';
import { DrawingPad } from '@/drawing/DrawingPad';
import { renderPng, type Stroke } from '@/drawing/strokes';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { type Draft, finished } from '@/lib/decorations';

/** 그리고, 원하면 꾸며서 올린다. 그림을 고치러 돌아가도 꾸민 것은 남는다. */
export default function NewStory() {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [items, setItems] = useState<Draft[]>([]);
  const [decorating, setDecorating] = useState(false);
  const { busy, error, run } = useAction();
  // 응답을 못 받아 다시 올려도 두 번 올라가지 않게 같은 ID를 쓴다.
  const id = useRef(Crypto.randomUUID());

  useEffect(() => {
    if (!decorating) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setDecorating(false);
      return true;
    });
    return () => back.remove();
  }, [decorating]);

  const post = () =>
    run(async () => {
      await api.addStory(id.current, renderPng(strokes), finished(items));
      router.back();
    });
  return (
    <Screen>
      <Note>{t.stories.note}</Note>
      {decorating ? (
        <Decorator items={items} onChange={setItems} locked={busy}>
          <StrokesImage strokes={strokes} label={t.stories.mine} />
        </Decorator>
      ) : (
        <DrawingPad strokes={strokes} onChange={setStrokes} locked={busy} />
      )}
      <Problem error={error} />
      {decorating ? null : <Button label={t.decorate.start} kind="plain" disabled={busy || !strokes.length} onPress={() => setDecorating(true)} />}
      <Button label={busy ? t.stories.posting : t.stories.post} disabled={busy || !strokes.length} onPress={post} />
      {decorating ? <TextButton label={t.decorate.redraw} disabled={busy} onPress={() => setDecorating(false)} /> : null}
    </Screen>
  );
}
