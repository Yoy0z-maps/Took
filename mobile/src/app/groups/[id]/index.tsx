import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { PersonRow } from '@/components/Avatars';
import { GamesToday } from '@/components/GamesToday';
import { Crayon, Doodle } from '@/components/sketch';
import { Body, Button, Card, Loading, Note, Problem, Row, Screen, TextButton, Title, useAction } from '@/components/ui';
import { api, type Group, type PastRound, type Round, type Step } from '@/lib/api';
import { isToday, time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';
import { refreshWidget, showInWidget } from '@/lib/widgetSync';
import { registerDevice, shouldAskForPush } from '@/push';
import { CRAYON, HAND, INK } from '@/theme';

const STATUS: Record<Step['status'], string> = { SUBMITTED: '완료', ACTIVE: '하는 중', WAITING: '기다리는 중', SKIPPED: '오늘은 불참' };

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
    return { group, round, history, games };
  }, [id]);
  const { data, error, reload, refresh, refreshing } = useLoad(load);

  const sendNudge = () =>
    nudge.run(async () => {
      setSent('');
      await api.nudge(id);
      setSent('툭! 찔렀어요.');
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
  const { group, round, history, games } = data;
  const mine = round?.my_turn;
  const active = round?.steps.find((s) => s.status === 'ACTIVE');
  const me = round?.steps.find((s) => s.user_id === (mine?.status === 'ACTIVE' ? active?.user_id : null));
  const canSitOut = (mine?.status === 'ACTIVE' || mine?.status === 'WAITING') && !me?.resting;

  const confirmSitOut = () =>
    Alert.alert('오늘은 불참할까요?', '이번 릴레이는 쉬고 다음 사람에게 넘겨요. 이어받을 사람이 없으면 릴레이가 내일까지 쉬어요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '불참하기',
        onPress: () =>
          sitOut.run(async () => {
            const { rest_until } = await api.sitOut(id);
            refreshWidget();
            await reload();
            if (rest_until) Alert.alert('내일까지 쉬어요', `${time(rest_until)}에 다시 이어져요. 그 전에 마음이 바뀌면 바로 해도 돼요.`);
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
              <Text style={styles.settingsText}>설정</Text>
            </Pressable>
          ),
        }}
      />
      <View>
        <Title>{`우리는 ${group.day}일째 하는 중`}</Title>
        <Crayon width={190} color={CRAYON.yellow} />
        <Doodle name="heart" fill={CRAYON.pink} size={36} style={styles.heart} />
      </View>
      <Problem error={error} onRetry={reload} />
      <Today group={group} round={round} last={history[0]} />
      {round ? (
        <Card>
          <Note>지금은</Note>
          <Title>{turnTitle(mine?.status === 'ACTIVE', active)}</Title>
          {round.steps.map((step) => (
            <PersonRow key={step.user_id} person={step} index={Math.max(0, group.members.findIndex((m) => m.user_id === step.user_id))} strong={step.status === 'ACTIVE'}>
              {step.resting ? '내일까지 쉬는 중' : STATUS[step.status]}
            </PersonRow>
          ))}
          {!mine ? <Note>이번 릴레이는 구경하고 다음부터 함께해요.</Note> : null}
          {mine?.status === 'ACTIVE' ? (
            <Button
              label={me?.resting ? '마음이 바뀌었어요, 할래요' : '시작하기'}
              kind={me?.resting ? 'plain' : 'main'}
              onPress={() => router.push({ pathname: '/turns/[id]', params: { id: mine.turn_id } })}
            />
          ) : null}
          {round.nudge_available_at && active && !active.resting ? (
            <NudgeButton availableAt={round.nudge_available_at} name={active.nickname} busy={nudge.busy} onPress={sendNudge} />
          ) : null}
          {sent && round.nudge_available_at ? <Note>{sent}</Note> : null}
          <Problem error={nudge.error} />
          {canSitOut ? <TextButton label="오늘은 불참하기" disabled={sitOut.busy} onPress={confirmSitOut} /> : null}
          <Problem error={sitOut.error} />
        </Card>
      ) : null}
      {games ? <GamesToday groupId={id} games={games} /> : null}
      <PushInvite />
      {history.length ? <Title>지난 릴레이</Title> : null}
      {history.map((past) => (
        <Row
          key={past.round_id}
          title={`${past.prompt_seq}. ${past.prompt}`}
          detail={[past.guessed_correctly ? '맞혔어요' : '못 맞혔어요', past.comment_count ? `댓글 ${past.comment_count}` : ''].filter(Boolean).join(' · ')}
          onPress={() => router.push({ pathname: '/rounds/[id]', params: { id: past.round_id } })}
        />
      ))}
    </Screen>
  );
}

function turnTitle(mine: boolean, active?: Step) {
  if (active?.resting) return '오늘은 쉬어 가요';
  return mine ? '네 차례야!' : `${active?.nickname ?? '친구'}님 차례`;
}

/** 제시어는 정답이므로, 아직 못 본 사람에게는 완성될 때까지 가린다. */
function Today({ group, round, last }: { group: Group; round: Round | null; last?: PastRound }) {
  if (round) {
    return (
      <Card>
        <Note>{`오늘의 주제 · ${round.prompt_seq}번째`}</Note>
        <Title>{round.prompt ?? '? ? ?'}</Title>
        {round.prompt ? null : <Note>릴레이가 완성되면 공개돼요.</Note>}
      </Card>
    );
  }
  const next = group.next_open_at ? `다음 주제는 ${time(group.next_open_at)}에 열려요.` : '';
  if (last && isToday(last.closed_at)) {
    return (
      <Card>
        <Note>오늘의 주제 · 완성!</Note>
        <Title>{last.prompt}</Title>
        <Body>{next}</Body>
      </Card>
    );
  }
  if (next) {
    return (
      <Card>
        <Note>오늘의 주제</Note>
        <Title>곧 시작해요</Title>
        <Body>{next}</Body>
      </Card>
    );
  }
  return (
    <Card>
      <Title>친구를 초대해요</Title>
      <Body>두 명부터 시작할 수 있어요. 초대 코드를 친구에게 보내 주세요.</Body>
      <Button label="초대 코드 보기" onPress={() => router.push({ pathname: '/groups/[id]/settings', params: { id: group.id } })} />
    </Card>
  );
}

/** 알림이 왜 필요한지 먼저 알려 주고, 누르면 운영체제의 권한 창을 띄운다. */
function PushInvite() {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    shouldAskForPush().then(setAsking);
  }, []);
  if (!asking) return null;
  return (
    <Card>
      <Body>내 차례가 되거나 친구가 툭! 찌르면 알려 드릴까요?</Body>
      <Button
        label="알림 받기"
        kind="plain"
        onPress={() => {
          setAsking(false);
          registerDevice(true);
        }}
      />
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
      <Button label={`${name}님 툭! 재촉하기`} kind="nudge" disabled={busy || early} onPress={onPress} />
      {early ? <Note>{`${time(availableAt)}부터 찌를 수 있어요.`}</Note> : null}
    </>
  );
}

const styles = StyleSheet.create({
  heart: { position: 'absolute', right: 8, top: 4 },
  settings: { minWidth: 44, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  settingsText: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 19, color: INK },
});
