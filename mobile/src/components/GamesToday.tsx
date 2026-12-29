import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SketchBox } from '@/components/sketch';
import { Card, Note, TextButton, Title } from '@/components/ui';
import { t } from '@/i18n';
import { gameStatus, type TodayGame, type TodayGames } from '@/lib/games';
import { CRAYON, HAND, INK, SOFT } from '@/theme';

/** 그룹 화면의 오늘의 게임. 켜 둔 게임이 없으면 고르러 가는 길만 보여 준다. */
export function GamesToday({ groupId, games }: { groupId: string; games: TodayGames }) {
  const more = () => router.push({ pathname: '/groups/[id]/games', params: { id: groupId } });
  return (
    <Card>
      <Note>{t.today.title}</Note>
      {games.games.length ? null : (
        <>
          <Title>{t.today.pick}</Title>
          <Note>{t.today.list}</Note>
        </>
      )}
      {games.games.map((game) => (
        <GameRow key={game.mode} game={game} minPlayers={games.min_players[game.mode]} opensAt={games.opens_at} />
      ))}
      <TextButton label={games.games.length ? t.today.choosePast : t.today.choose} onPress={more} />
    </Card>
  );
}

export function GameRow({ game, minPlayers, opensAt }: { game: TodayGame; minPlayers: number; opensAt: string }) {
  const { session } = game;
  return (
    <TodayRow
      name={t.modes[game.mode].name}
      status={gameStatus(game, minPlayers, opensAt)}
      todo={Boolean(session?.todo)}
      onPress={session ? () => router.push({ pathname: '/games/[id]', params: { id: session.session_id } }) : undefined}
    />
  );
}

/** 오늘 할 것 한 줄. 지금 할 수 있으면 노랗게, 아직 열리지 않았으면 흐리게 보인다. */
export function TodayRow({ name, status, todo = false, onPress }: { name: string; status: string; todo?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [pressed && { opacity: 0.7 }, !onPress && { opacity: 0.6 }]}
    >
      <SketchBox fill={todo ? CRAYON.yellow : 'white'} lineWidth={1.4} radius={14} style={styles.row}>
        <View style={styles.words}>
          <Text style={styles.name}>{name}</Text>
          <Text style={[styles.status, todo && { color: INK }]}>{status}</Text>
        </View>
        {onPress ? <Text style={styles.go}>{todo ? t.today.go : t.today.see}</Text> : null}
      </SketchBox>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, minHeight: 60 },
  words: { flex: 1 },
  name: { fontFamily: HAND, letterSpacing: -1, fontSize: 22, color: INK },
  status: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 17, color: SOFT },
  go: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: INK },
});
