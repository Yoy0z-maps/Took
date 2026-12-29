import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Check } from '@/components/Agreements';
import { Body, Card, Loading, Note, Problem, Row, Screen, Title, useAction } from '@/components/ui';
import { SPACE, t } from '@/i18n';
import { api } from '@/lib/api';
import { howToPlay, type GameMode, type PastGame } from '@/lib/games';
import { useSession } from '@/lib/session';
import { clock, dayLabel } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';

const MODES: GameMode[] = ['BATTLE', 'CHALLENGE', 'LIAR'];

const outcome = (game: PastGame) => {
  if (game.status === 'INCOMPLETE') return t.games.incomplete;
  if (game.mode !== 'LIAR') return t.games.completed;
  return game.liar_caught ? t.games.caught : t.games.escaped;
};

/** 방장이 게임을 켜고 끄고, 모두가 {t.games.past}을 본다. */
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
      <Body>{owner ? t.games.ownerNote(clock(games.opens_at)) : t.games.memberNote}</Body>
      <Problem error={failed ?? error} />
      {MODES.map((mode) => (
        <Card key={mode}>
          <Check on={games.enabled.includes(mode)} disabled={!owner || busy} label={t.modes[mode].name} onPress={() => toggle(mode)} />
          <Note>{[howToPlay(mode, games.ai_available), t.games.from(games.min_players[mode])].join(SPACE)}</Note>
        </Card>
      ))}
      {games.ai_available ? (
        <Card>
          <Check on={games.ai_judge} disabled={!owner || busy} label={t.games.ai} onPress={() => save(games.enabled, !games.ai_judge)} />
          <Note>{t.games.aiNote}</Note>
        </Card>
      ) : null}
      {past.length ? <Title>{t.games.past}</Title> : null}
      {past.map((game) => (
        <Row
          key={game.session_id}
          title={game.keyword}
          detail={`${dayLabel(game.round_date)} · ${t.modes[game.mode].name} · ${outcome(game)}`}
          onPress={() => router.push({ pathname: '/games/[id]', params: { id: game.session_id } })}
        />
      ))}
    </Screen>
  );
}
