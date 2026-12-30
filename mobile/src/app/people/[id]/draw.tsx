import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Alert } from 'react-native';
import { DrawAndSend } from '@/components/DrawAndSend';
import { t } from '@/i18n';
import { api } from '@/lib/api';

/** 친구 그려 주기. 받은 친구만 볼 수 있다. */
export default function DrawFriend() {
  const { id: friend, name } = useLocalSearchParams<{ id: string; name: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t.people.draw(name) }} />
      <DrawAndSend
        note={t.people.drawNote(name)}
        label={t.turn.send}
        busyLabel={t.turn.sending}
        send={async (id, png) => {
          await api.addPortrait(friend, id, png);
          Alert.alert(t.people.sent);
          router.back();
        }}
      />
    </>
  );
}
