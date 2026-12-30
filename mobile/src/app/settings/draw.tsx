import { router } from 'expo-router';
import { useState } from 'react';
import { Button, Problem, Screen, useAction } from '@/components/ui';
import { DrawingPad } from '@/drawing/DrawingPad';
import { renderPng, type Stroke } from '@/drawing/strokes';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { AVATAR_SIZE } from '@/lib/avatar';
import { useSession } from '@/lib/session';

export default function DrawProfile() {
  const { setProfile } = useSession();
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const { busy, error, run } = useAction();
  return (
    <Screen>
      <DrawingPad strokes={strokes} onChange={setStrokes} />
      <Problem error={error} />
      <Button
        label={busy ? t.profile.saving : t.profile.use}
        disabled={busy || !strokes.length}
        onPress={() =>
          run(async () => {
            setProfile(await api.saveAvatar(renderPng(strokes, AVATAR_SIZE)));
            router.back();
          })
        }
      />
    </Screen>
  );
}
