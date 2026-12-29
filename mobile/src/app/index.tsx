import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Avatars } from '@/components/Avatars';
import { Crayon } from '@/components/sketch';
import { Body, Button, Card, Field, Loading, Note, Problem, Row, Screen, TextButton, Title, useAction } from '@/components/ui';
import { api, type Group } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/useLoad';
import { forgetDevice } from '@/push';
import { CRAYON } from '@/theme';

const open = (group: Group) =>
  router.push({ pathname: '/groups/[id]', params: { id: group.id } });

const status = (group: Group, me?: string) => {
  const now = group.active ? (group.active.user_id === me ? '네 차례야!' : `${group.active.nickname}님 차례`) : group.next_open_at ? '다음 주제를 기다려요' : '친구를 초대해요';
  return `${group.day}일째 · ${now}`;
};

export default function Home() {
  const { profile } = useSession();
  const { data: groups, error, reload, refresh, refreshing } = useLoad(api.groups);
  const create = useAction();
  const join = useAction();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  if (!groups && !error) return <Loading />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <View>
        <Title>{profile?.nickname}님, 안녕!</Title>
        <Crayon width={130} color={CRAYON.yellow} />
        {profile ? (
          <Pressable accessibilityRole="button" accessibilityLabel="프로필 사진 바꾸기" hitSlop={8} onPress={() => router.push('/profile')} style={styles.me}>
            <Avatar person={profile} index={0} size={58} />
          </Pressable>
        ) : null}
      </View>
      <Problem error={error} onRetry={reload} />
      {groups?.map((group) => (
        <Row
          key={group.id}
          title={group.name}
          detail={
            <>
              <Note>{status(group, profile?.user_id)}</Note>
              {group.games_to_do ? <Body>{`지금 할 수 있는 게임 ${group.games_to_do}개!`}</Body> : null}
              <Avatars people={group.members} />
            </>
          }
          onPress={() => open(group)}
        />
      ))}
      {groups?.length === 0 ? <Body>아직 그룹이 없어요. 새로 만들거나 친구의 코드로 들어가세요.</Body> : null}
      {groups?.length && !adding ? (
        <Button label="+ 그룹 추가하기" kind="plain" onPress={() => setAdding(true)} />
      ) : (
        <>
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
                  setAdding(false);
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
              kind="plain"
              disabled={create.busy || !name.trim()}
              onPress={() =>
                create.run(async () => {
                  open(await api.createGroup(name));
                  setName('');
                  setAdding(false);
                })
              }
            />
          </Card>
        </>
      )}
      <TextButton
        label="로그아웃"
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

const styles = StyleSheet.create({
  me: { position: 'absolute', right: 2, top: 0 },
});
