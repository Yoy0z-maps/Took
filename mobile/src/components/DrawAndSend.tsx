import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import { Button, Note, Problem, Screen, useAction } from '@/components/ui';
import { DrawingPad } from '@/drawing/DrawingPad';
import { renderPng, type Stroke } from '@/drawing/strokes';

/** 한 장을 그려 보내는 화면. 응답을 못 받아 다시 보내도 두 번 올라가지 않게 같은 ID를 쓴다. */
export function DrawAndSend({ note, label, busyLabel, send }: { note: string; label: string; busyLabel: string; send: (id: string, png: Uint8Array) => Promise<void> }) {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const { busy, error, run } = useAction();
  const id = useRef(Crypto.randomUUID());
  return (
    <Screen>
      <Note>{note}</Note>
      <DrawingPad strokes={strokes} onChange={setStrokes} locked={busy} />
      <Problem error={error} />
      <Button label={busy ? busyLabel : label} disabled={busy || !strokes.length} onPress={() => run(() => send(id.current, renderPng(strokes)))} />
    </Screen>
  );
}
