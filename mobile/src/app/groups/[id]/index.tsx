import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { PersonRow } from '@/components/Avatars';
import { GamesToday } from '@/components/GamesToday';
import { RelayResult } from '@/components/RelayResult';
import { Crayon, Doodle } from '@/components/sketch';
import { Body, Button, Card, Loading, Note, Problem, Row, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Group, type PastRound, type Round, type Step } from '@/lib/api';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';
import { refreshWidget, showInWidget } from '@/lib/widgetSync';
import { CRAYON, HAND, INK } from '@/theme';

export default function GroupScreen() {
  const { id, nudge: nudgeParam } = useLocalSearchParams<{ id: string; nudge?: string }>();
  const nudge = useAction();
  const sitOut = useAction();
  const [sent, setSent] = useState('');

  const load = useCallback(async () => {
    const [group, round, history, games] = await Promise.all([
      api.group(id),
      api.currentRound(id),
      api.history(id),
      // 게임을 못 불러와도 릴레이는 할 수 있어야 한다.
      api.games(id).catch(() => null),
    ]);
    showInWidget(id);
    // 다음 릴레이가 시작되기 전까지는 방금 끝난 릴레이를 지난 릴레이로 보내지 않고 여기서 보여 준다.
    // 못 불러오면 지난 릴레이 목록에 남긴다.
    const finished = !round && history[0] ? await api.result(history[0].round_id).catch(() => null) : null;
    return { group, round, history, games, finished };
  }, [id]);
  const { data, error, reload, refresh, refreshing } = useLoad(load);

  const sendNudge = () =>
    nudge.run(async () => {
      setSent('');
      await api.nudge(id);
      setSent(t.group.nudged);
      await reload();
    });

  // 위젯의 툭! 버튼으로 열렸을 때 한 번만 찌른다.
  useEffect(() => {
    if (nudgeParam !== '1') return;
    router.setParams({ nudge: undefined });
    sendNudge();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nudgeParam]);

  if (!data) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const { group, round, history, games, finished } = data;
  const past = history.filter((h) => h.round_id !== finished?.round_id);
  const mine = round?.my_turn;
  const active = round?.steps.find((s) => s.status === 'ACTIVE');
  const me = round?.steps.find((s) => s.user_id === (mine?.status === 'ACTIVE' ? active?.user_id : null));
  const canSitOut = (mine?.status === 'ACTIVE' || mine?.status === 'WAITING') && !me?.resting;

  const confirmSitOut = () =>
    Alert.alert(t.group.askSitOut, t.group.sitOutMeans, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.group.sitOutYes,
        onPress: () =>
          sitOut.run(async () => {
            const { rest_until } = await api.sitOut(id);
            refreshWidget();
            await reload();
            if (rest_until) Alert.alert(t.group.rested, t.group.restedUntil(time(rest_until)));
          }),
      },
    ]);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Stack.Screen
        options={{
          title: group.name,
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.push({ pathname: '/groups/[id]/settings', params: { id } })}
              style={styles.settings}
            >
              <Text style={styles.settingsText}>{t.common.settings}</Text>
            </Pressable>
          ),
        }}
      />
      <View>
        <Title>{t.group.day(group.day)}</Title>
        <Crayon width={190} color={CRAYON.yellow} />
        <Doodle name="heart" fill={CRAYON.pink} size={36} style={styles.heart} />
      </View>
      <Problem error={error} onRetry={reload} />
      <Today group={group} round={round} last={history[0]} />
      {finished ? <RelayResult key={finished.round_id} result={finished} onChange={reload} /> : null}
      {round ? (
        <Card>
          <Note>{t.group.now}</Note>
          <Title>{turnTitle(mine?.status === 'ACTIVE', active)}</Title>
          {round.steps.map((step) => (
            <PersonRow key={step.user_id} person={step} index={Math.max(0, group.members.findIndex((m) => m.user_id === step.user_id))} strong={step.status === 'ACTIVE'}>
              {step.resting ? t.group.resting : t.group.status[step.status]}
            </PersonRow>
          ))}
          {!mine ? <Note>{t.group.watching}</Note> : null}
          {mine?.status === 'ACTIVE' ? (
            <Button
              label={me?.resting ? t.group.changedMind : t.group.start}
              kind={me?.resting ? 'plain' : 'main'}
              onPress={() => router.push({ pathname: '/turns/[id]', params: { id: mine.turn_id } })}
            />
          ) : null}
          {round.nudge_available_at && active && !active.resting ? (
            <NudgeButton availableAt={round.nudge_available_at} name={active.nickname} busy={nudge.busy} onPress={sendNudge} />
          ) : null}
          {sent && round.nudge_available_at ? <Note>{sent}</Note> : null}
          <Problem error={nudge.error} />
          {canSitOut ? <TextButton label={t.group.sitOut} disabled={sitOut.busy} onPress={confirmSitOut} /> : null}
          <Problem error={sitOut.error} />
        </Card>
      ) : null}
      {games ? <GamesToday groupId={id} games={games} /> : null}
      {past.length ? <Title>{t.group.past}</Title> : null}
      {past.map((one) => (
        <Row
          key={one.round_id}
          title={`${one.prompt_seq}. ${one.prompt}`}
          detail={[one.guessed_correctly ? t.group.guessed : t.group.missed, one.comment_count ? t.group.comments(one.comment_count) : ''].filter(Boolean).join(' · ')}
          onPress={() => router.push({ pathname: '/rounds/[id]', params: { id: one.round_id } })}
        />
      ))}
    </Screen>
  );
}

function turnTitle(mine: boolean, active?: Step) {
  if (active?.resting) return t.group.restToday;
  return mine ? t.group.yourTurn : t.group.turnOf(active?.nickname ?? t.common.friend);
}

/** 제시어는 정답이므로, 아직 못 본 사람에게는 완성될 때까지 가린다. */
function Today({ group, round, last }: { group: Group; round: Round | null; last?: PastRound }) {
  if (round) {
    return (
      <Card>
        <Note>{t.group.nth(round.prompt_seq)}</Note>
        <Title>{round.prompt ?? '? ? ?'}</Title>
        {round.prompt ? null : <Note>{t.group.hidden}</Note>}
      </Card>
    );
  }
  const next = group.next_open_at ? t.group.next(time(group.next_open_at)) : '';
  if (last) {
    return (
      <>
        {next ? null : <Invite group={group} />}
        <Card>
          <Note>{t.group.todayDone}</Note>
          <Title>{last.prompt}</Title>
          {next ? <Body>{next}</Body> : null}
        </Card>
      </>
    );
  }
  if (next) {
    return (
      <Card>
        <Note>{t.group.today}</Note>
        <Title>{t.group.soon}</Title>
        <Body>{next}</Body>
      </Card>
    );
  }
  return <Invite group={group} />;
}

/** 함께할 사람이 모자라 다음 릴레이가 열리지 않는다. */
function Invite({ group }: { group: Group }) {
  return (
    <Card>
      <Title>{t.group.invite}</Title>
      <Body>{t.group.inviteHow}</Body>
      <Button label={t.group.seeCode} onPress={() => router.push({ pathname: '/groups/[id]/settings', params: { id: group.id } })} />
    </Card>
  );
}

interface NudgeProps {
  availableAt: string;
  name: string;
  busy: boolean;
  onPress: () => void;
}

function NudgeButton({ availableAt, name, busy, onPress }: NudgeProps) {
  // 화면은 20초마다 새로 고쳐지므로 별도 타이머 없이 그때 다시 판단한다.
  const early = new Date(availableAt).getTime() > Date.now();
  return (
    <>
      <Button label={t.group.nudge(name)} kind="nudge" disabled={busy || early} onPress={onPress} />
      {early ? <Note>{t.group.nudgeFrom(time(availableAt))}</Note> : null}
    </>
  );
}

const styles = StyleSheet.create({
  heart: { position: 'absolute', right: 8, top: 4 },
  settings: { minWidth: 44, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  settingsText: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 19, color: INK },
});
