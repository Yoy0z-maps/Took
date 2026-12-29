import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Field, Loading, Note, Problem, Row, Screen, Title, useAction } from '@/components/ui';
import { api, type Group } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/useLoad';
import { forgetDevice } from '@/push';

const open = (group: Group) =>
  router.push({ pathname: '/groups/[id]', params: { id: group.id } });

export default function Home() {
  const { profile } = useSession();
  const { data: groups, error, reload, refresh, refreshing } = useLoad(api.groups);
  const create = useAction();
  const join = useAction();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  if (!groups && !error) return <Loading />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Title>{profile?.nickname}님, 안녕!</Title>
      <Problem error={error} onRetry={reload} />
      {groups?.map((group) => (
        <Row
          key={group.id}
          title={group.name}
          detail={group.members.map((m) => m.nickname).join(', ')}
          onPress={() => open(group)}
        />
      ))}
      {groups?.length === 0 ? <Body>아직 그룹이 없어요. 새로 만들거나 친구의 코드로 들어가세요.</Body> : null}
      <Card>
        <Note>친구에게 받은 코드</Note>
        <Field
          value={code}
          onChangeText={setCode}
          placeholder="ABC234"
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={8}
        />
        <Problem error={join.error} />
        <Button
          label="코드로 들어가기"
          disabled={join.busy || code.trim().length < 6}
          onPress={() =>
            join.run(async () => {
              open(await api.joinGroup(code));
              setCode('');
            })
          }
        />
      </Card>
      <Card>
        <Note>새 그룹 이름</Note>
        <Field value={name} onChangeText={setName} placeholder="우리" maxLength={30} />
        <Problem error={create.error} />
        <Button
          label="그룹 만들기"
          disabled={create.busy || !name.trim()}
          onPress={() =>
            create.run(async () => {
              open(await api.createGroup(name));
              setName('');
            })
          }
        />
      </Card>
      <Button
        label="로그아웃"
        kind="plain"
        onPress={() =>
          Alert.alert('로그아웃할까요?', undefined, [
            { text: '취소', style: 'cancel' },
            {
              text: '로그아웃',
              style: 'destructive',
              onPress: async () => {
                await forgetDevice();
                await supabase.auth.signOut({ scope: 'local' });
              },
            },
          ])
        }
      />
    </Screen>
  );
}
