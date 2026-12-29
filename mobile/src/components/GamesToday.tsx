import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SketchBox } from '@/components/sketch';
import { Card, Note, TextButton, Title } from '@/components/ui';
import { GAMES, gameStatus, type TodayGame, type TodayGames } from '@/lib/games';
import { CRAYON, HAND, INK, SOFT } from '@/theme';

/** 그룹 화면의 오늘의 게임. 켜 둔 게임이 없으면 고르러 가는 길만 보여 준다. */
export function GamesToday({ groupId, games }: { groupId: string; games: TodayGames }) {
  const more = () => router.push({ pathname: '/groups/[id]/games', params: { id: groupId } });
  return (
    <Card>
      <Note>오늘의 게임</Note>
      {games.games.length ? null : (
        <>
          <Title>같이 할 게임을 골라요</Title>
          <Note>그림 대결, 4초 챌린지, 라이어 게임이 있어요.</Note>
        </>
      )}
      {games.games.map((game) => (
        <GameRow key={game.mode} game={game} minPlayers={games.min_players[game.mode]} />
      ))}
      <TextButton label={games.games.length ? '게임 고르기 · 지난 게임' : '게임 고르기'} onPress={more} />
    </Card>
  );
}

function GameRow({ game, minPlayers }: { game: TodayGame; minPlayers: number }) {
  const { session } = game;
  const todo = Boolean(session?.todo);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !session }}
      disabled={!session}
      onPress={() => session && router.push({ pathname: '/games/[id]', params: { id: session.session_id } })}
      style={({ pressed }) => [pressed && { opacity: 0.7 }, !session && { opacity: 0.6 }]}
    >
      <SketchBox fill={todo ? CRAYON.yellow : 'white'} lineWidth={1.4} radius={14} style={styles.row}>
        <View style={styles.words}>
          <Text style={styles.name}>{GAMES[game.mode].name}</Text>
          <Text style={[styles.status, todo && { color: INK }]}>{gameStatus(game, minPlayers)}</Text>
        </View>
        {session ? <Text style={styles.go}>{todo ? '하러 가기' : '보기'}</Text> : null}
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
