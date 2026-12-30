import { useState } from 'react';
import { Share } from 'react-native';
import { PersonRow } from '@/components/Avatars';
import { openPerson } from '@/components/Posts';
import { Button, Card, Field, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Profile } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

/** 친구 목록과 요청, 친구 코드. */
export default function FriendsScreen() {
  const { data, error, reload, refresh, refreshing } = useLoad(api.friends);
  const { busy, error: failed, run } = useAction();
  const add = useAction();
  const [code, setCode] = useState('');
  const [done, setDone] = useState('');
  if (!data) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const act = (work: (id: string) => Promise<unknown>, person: Profile) => () =>
    run(async () => {
      await work(person.user_id);
      await reload();
    });
  const row = (person: Profile, i: number, children?: React.ReactNode) => (
    <PersonRow key={person.user_id} person={person} index={i} onPress={() => openPerson(person)}>
      {children}
    </PersonRow>
  );

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Problem error={error ?? failed} />
      {data.received.length ? (
        <Card>
          <Note>{t.friends.received}</Note>
          {data.received.map((p, i) => (
            <Card key={p.user_id}>
              {row(p, i)}
              <Button label={t.people.accept} disabled={busy} onPress={act(api.befriend, p)} />
              <TextButton label={t.people.decline} disabled={busy} onPress={act(api.unfriend, p)} />
            </Card>
          ))}
        </Card>
      ) : null}
      <Card>
        <Note>{t.people.friends(data.friends.length)}</Note>
        {data.friends.map((p, i) => row(p, i))}
        {data.friends.length ? null : <Note>{t.friends.empty}</Note>}
      </Card>
      <Card>
        <Note>{t.friends.theirs}</Note>
        <Field value={code} onChangeText={setCode} placeholder="ABCD2345" autoCapitalize="characters" autoCorrect={false} maxLength={8} />
        <Problem error={add.error} />
        {done ? <Note>{done}</Note> : null}
        <Button
          label={t.people.request}
          disabled={add.busy || code.trim().length < 8}
          onPress={() =>
            add.run(async () => {
              setDone('');
              const { relation } = await api.requestByCode(code);
              setDone(relation === 'FRIENDS' ? t.friends.now : t.friends.requested);
              setCode('');
              await reload();
            })
          }
        />
      </Card>
      <Card>
        <Note>{t.friends.code}</Note>
        <Title>{data.code}</Title>
        <Note>{t.friends.codeNote}</Note>
        <Button label={t.friends.send} kind="plain" onPress={() => Share.share({ message: t.friends.message(data.code) })} />
      </Card>
      {data.sent.length ? (
        <Card>
          <Note>{t.friends.waiting}</Note>
          {data.sent.map((p, i) => row(p, i, <TextButton label={t.common.cancel} disabled={busy} onPress={act(api.unfriend, p)} />))}
        </Card>
      ) : null}
    </Screen>
  );
}
