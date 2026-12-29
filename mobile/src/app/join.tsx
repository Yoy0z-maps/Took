import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Button, Card, Field, Note, Problem, Screen, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';

/** 초대 링크로 들어온 화면. 코드는 채워져 있고, 들어갈지는 직접 누른다. */
export default function Join() {
  const { code: invited = '' } = useLocalSearchParams<{ code: string }>();
  return <JoinForm key={invited} invited={invited} />;
}

function JoinForm({ invited }: { invited: string }) {
  const [code, setCode] = useState(invited);
  const { busy, error, run } = useAction();
  return (
    <Screen>
      <Title>{t.invited.title}</Title>
      <Card>
        <Note>{t.settings.code}</Note>
        <Field value={code} onChangeText={setCode} placeholder="ABC234" autoCapitalize="characters" autoCorrect={false} maxLength={8} />
        <Problem error={error} />
        <Button
          label={t.home.enter}
          disabled={busy || code.trim().length < 6}
          onPress={() =>
            run(async () => {
              const group = await api.joinGroup(code);
              router.replace({ pathname: '/groups/[id]', params: { id: group.id } });
            })
          }
        />
      </Card>
    </Screen>
  );
}
