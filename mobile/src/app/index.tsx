import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar, Avatars } from '@/components/Avatars';
import { GameRow, TodayRow } from '@/components/GamesToday';
import { Crayon } from '@/components/sketch';
import { Body, Button, Card, Field, Loading, Note, Problem, Screen, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Group, type Round } from '@/lib/api';
import type { GameMode, TodayGames } from '@/lib/games';
import { useSession } from '@/lib/session';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';
import { CRAYON, HAND, INK } from '@/theme';

const open = (group: Group) =>
  router.push({ pathname: '/groups/[id]', params: { id: group.id } });

interface Today {
  group: Group;
  round: Round | null;
  games: TodayGames | null;
}

/** 그룹마다 오늘의 릴레이와 게임을 함께 부른다. 한 그룹의 것을 못 불러와도 나머지는 보여 준다. */
async function loadToday(): Promise<Today[]> {
  const groups = await api.groups();
  return Promise.all(
    groups.map(async (group) => {
      const [round, games] = await Promise.all([
        group.active ? api.currentRound(group.id).catch(() => null) : null,
        api.games(group.id).catch(() => null),
      ]);
      return { group, round, games };
    }),
  );
}

export default function Home() {
  const { profile } = useSession();
  const { data: today, error, reload, refresh, refreshing } = useLoad(loadToday);
  const create = useAction();
  const join = useAction();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  if (!today && !error) return <Loading />;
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
      {today?.map((one) => <GroupToday key={one.group.id} {...one} owner={one.group.owner_id === profile?.user_id} />)}
      {today?.length === 0 ? <Body>{t.home.empty}</Body> : null}
      {today?.length && !adding ? (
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
    </Screen>
  );
}

/** 그룹 하나와, 거기서 오늘 할 것들. */
function GroupToday({ group, round, games, owner }: Today & { owner: boolean }) {
  return (
    <Card>
      <Pressable accessibilityRole="button" onPress={() => open(group)} style={({ pressed }) => [styles.group, pressed && { opacity: 0.7 }]}>
        <View style={styles.groupTop}>
          <Text style={styles.groupName}>{group.name}</Text>
          <Text style={styles.see}>{t.today.see}</Text>
        </View>
        <Note>{t.group.day(group.day)}</Note>
        <Avatars people={group.members} />
      </Pressable>
      <RelayRow group={group} round={round} />
      {games?.games.map((game) => (
        <GameRow key={game.mode} game={game} minPlayers={games.min_players[game.mode]} opensAt={games.opens_at} />
      ))}
      {games && !games.games.length ? (
        <TodayRow
          name={owner ? t.today.pick : t.today.title}
          status={owner ? (Object.keys(games.min_players) as GameMode[]).map((m) => t.modes[m].name).join(' · ') : t.games.memberNote}
          onPress={() => router.push({ pathname: '/groups/[id]/games', params: { id: group.id } })}
        />
      ) : null}
    </Card>
  );
}

/** 내 차례면 바로 그리러 가고, 아니면 그룹 화면을 연다. */
function RelayRow({ group, round }: { group: Group; round: Round | null }) {
  const turn = round?.my_turn?.status === 'ACTIVE' ? round.my_turn : null;
  const resting = round?.steps.some((s) => s.status === 'ACTIVE' && s.resting);
  const name = t.home.relay;
  if (resting) return <TodayRow name={name} status={t.group.restToday} onPress={() => open(group)} />;
  if (turn) {
    return <TodayRow name={name} status={t.group.yourTurn} todo onPress={() => router.push({ pathname: '/turns/[id]', params: { id: turn.turn_id } })} />;
  }
  const status = group.active ? t.group.turnOf(group.active.nickname) : group.next_open_at ? t.group.next(time(group.next_open_at)) : t.group.invite;
  return <TodayRow name={name} status={status} onPress={() => open(group)} />;
}

const styles = StyleSheet.create({
  group: { gap: 6 },
  groupTop: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  groupName: { flex: 1, fontFamily: HAND, letterSpacing: -1.1, fontSize: 24, lineHeight: 30, color: INK },
  see: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: INK },
  me: { position: 'absolute', right: 2, top: 0 },
});
