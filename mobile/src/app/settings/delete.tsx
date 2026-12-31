import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { forgetAge } from '@/lib/age';
import { api } from '@/lib/api';
import { openPrivacy } from '@/lib/legal';
import { appleCodeForDeletion, usesApple } from '@/lib/login';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** 무엇이 지워지고 남는지 먼저 보여 준 뒤 계정을 지운다. */
export default function DeleteAccount() {
  const { busy, error, run } = useAction();
  const { profile } = useSession();
  const [done, setDone] = useState(false);

  const leave = () => supabase.auth.signOut({ scope: 'local' });
  const remove = () =>
    run(async () => {
      const apple = await usesApple();
      const code = apple ? await appleCodeForDeletion() : null;
      if (code === 'CANCELLED') return;
      const { apple_revoked } = await api.deleteAccount(code ?? undefined);
      if (profile) forgetAge(profile.user_id);
      setDone(true);
      if (!apple || apple_revoked) return await leave();
      Alert.alert(
        t.remove.done,
        t.remove.apple,
        [{ text: t.common.ok, onPress: leave }],
        { onDismiss: leave },
      );
    });

  return (
    <Screen>
      <Title>{t.remove.title}</Title>
      <Card>
        <Body>{t.remove.what}</Body>
        <Note>{t.remove.whatList}</Note>
      </Card>
      <Card>
        <Body>{t.remove.friends}</Body>
        <Note>{t.remove.friendsSee}</Note>
      </Card>
      <TextButton label={t.join.privacy} onPress={openPrivacy} />
      <Problem error={error} />
      <Button
        label={busy ? t.remove.busy : t.remove.button}
        kind="nudge"
        disabled={busy || done}
        onPress={() =>
          Alert.alert(t.remove.ask, t.remove.askMeans, [
            { text: t.common.cancel, style: 'cancel' },
            { text: t.remove.yes, style: 'destructive', onPress: remove },
          ])
        }
      />
    </Screen>
  );
}
