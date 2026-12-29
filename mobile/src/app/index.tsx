import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Avatars } from '@/components/Avatars';
import { Crayon } from '@/components/sketch';
import { Body, Button, Card, Field, Loading, Note, Problem, Row, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Group } from '@/lib/api';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/useLoad';
import { forgetDevice } from '@/push';
import { CRAYON } from '@/theme';

const open = (group: Group) =>
  router.push({ pathname: '/groups/[id]', params: { id: group.id } });

const status = (group: Group, me?: string) => {
  const now = group.active ? (group.active.user_id === me ? t.group.yourTurn : t.group.turnOf(group.active.nickname)) : group.next_open_at ? t.home.waitingNext : t.group.invite;
  return t.home.day(group.day, now);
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
        <Title>{t.home.hello(profile?.nickname ?? '')}</Title>
        <Crayon width={130} color={CRAYON.yellow} />
        {profile ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t.home.changePhoto} hitSlop={8} onPress={() => router.push('/profile')} style={styles.me}>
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
              {group.games_to_do ? <Body>{t.home.toDo(group.games_to_do)}</Body> : null}
              <Avatars people={group.members} />
            </>
          }
          onPress={() => open(group)}
        />
      ))}
      {groups?.length === 0 ? <Body>{t.home.empty}</Body> : null}
      {groups?.length && !adding ? (
        <Button label={t.home.add} kind="plain" onPress={() => setAdding(true)} />
      ) : (
        <>
          <Card>
            <Note>{t.home.codeFromFriend}</Note>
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
              label={t.home.enter}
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
            <Note>{t.home.newName}</Note>
            <Field value={name} onChangeText={setName} placeholder={t.home.namePlaceholder} maxLength={30} />
            <Problem error={create.error} />
            <Button
              label={t.home.create}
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
        label={t.common.logOut}
        onPress={() =>
          Alert.alert(t.home.askLogOut, undefined, [
            { text: t.common.cancel, style: 'cancel' },
            {
              text: t.common.logOut,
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
