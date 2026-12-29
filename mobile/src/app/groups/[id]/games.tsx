import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Check } from '@/components/Agreements';
import { Body, Card, Loading, Note, Problem, Row, Screen, Title, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import { dayLabel, GAMES, type GameMode, type PastGame } from '@/lib/games';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';

const MODES: GameMode[] = ['BATTLE', 'CHALLENGE', 'LIAR'];

const outcome = (game: PastGame) => {
  if (game.status === 'INCOMPLETE') return '완성하지 못했어요';
  if (game.mode !== 'LIAR') return '완성!';
  return game.liar_caught ? '라이어를 찾았어요' : '라이어가 이겼어요';
};

/** 방장이 게임을 켜고 끄고, 모두가 지난 게임을 본다. */
export default function GroupGames() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const load = useCallback(async () => {
    const [group, games, past] = await Promise.all([api.group(id), api.games(id), api.pastGames(id)]);
    return { group, games, past };
  }, [id]);
  const { data, error, reload, refresh, refreshing } = useLoad(load);
  const { busy, error: failed, run } = useAction();

  if (!data) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const { group, games, past } = data;
  const owner = group.owner_id === profile?.user_id;
  const save = (enabled: GameMode[], aiJudge: boolean) =>
    run(async () => {
      await api.saveGames(id, enabled, aiJudge);
      await reload();
    });
  const toggle = (mode: GameMode) =>
    save(games.enabled.includes(mode) ? games.enabled.filter((m) => m !== mode) : [...games.enabled, mode], games.ai_judge);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Body>{owner ? '켜 둔 게임은 매일 오전 9시에 하나씩 열려요.' : '게임은 방장이 켜고 끌 수 있어요.'}</Body>
      <Problem error={failed ?? error} />
      {MODES.map((mode) => (
        <Card key={mode}>
          <Check on={games.enabled.includes(mode)} disabled={!owner || busy} label={GAMES[mode].name} onPress={() => toggle(mode)} />
          <Note>{`${GAMES[mode].how} ${games.min_players[mode]}\u2060명부터 할 수 있어요.`}</Note>
        </Card>
      ))}
      <Card>
        <Check on={games.ai_judge} disabled={!owner || busy} label="툭AI와 함께하기" onPress={() => save(games.enabled, !games.ai_judge)} />
        <Note>그림 대결에서 한 표를 던지고, 4초 챌린지에 점수를 매겨요. 그린 친구가 모두 동의한 판에만 참여해요.</Note>
      </Card>
      {past.length ? <Title>지난 게임</Title> : null}
      {past.map((game) => (
        <Row
          key={game.session_id}
          title={game.keyword}
          detail={`${dayLabel(game.round_date)} · ${GAMES[game.mode].name} · ${outcome(game)}`}
          onPress={() => router.push({ pathname: '/games/[id]', params: { id: game.session_id } })}
        />
      ))}
    </Screen>
  );
}
