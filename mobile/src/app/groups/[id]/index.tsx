import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Share } from 'react-native';
import { Body, Button, Card, Loading, Note, Problem, Row, Screen, Title, useAction } from '@/components/ui';
import { api, type Group, type Round } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';
import { showInWidget } from '@/lib/widgetSync';
import { registerDevice, shouldAskForPush } from '@/push';

const time = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const STATUS = { SUBMITTED: '완료', ACTIVE: '하는 중', WAITING: '대기' };

export default function GroupScreen() {
  const { id, nudge: nudgeParam } = useLocalSearchParams<{ id: string; nudge?: string }>();
  const { profile } = useSession();
  const nudge = useAction();
  const leave = useAction();
  const [sent, setSent] = useState('');

  const load = useCallback(async () => {
    const [group, round, history] = await Promise.all([api.group(id), api.currentRound(id), api.history(id)]);
    showInWidget(id);
    return { group, round, history };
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
  const { group, round, history } = data;
  const confirmLeave = () =>
    Alert.alert('그룹에서 나갈까요?', '진행 중인 내 차례는 건너뛰게 돼요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '나가기',
        style: 'destructive',
        onPress: () =>
          leave.run(async () => {
            await api.removeMember(id, profile!.user_id);
            router.back();
          }),
      },
    ]);

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Stack.Screen options={{ title: group.name }} />
      <Problem error={error} onRetry={reload} />
      {round ? <Progress round={round} /> : <Waiting group={group} />}
      {round?.nudge_available_at ? (
        <NudgeButton
          availableAt={round.nudge_available_at}
          name={round.steps.find((s) => s.status === 'ACTIVE')?.nickname ?? '친구'}
          busy={nudge.busy}
          onPress={sendNudge}
        />
      ) : null}
      {sent && round?.nudge_available_at ? <Note>{sent}</Note> : null}
      <Problem error={nudge.error} />
      <PushInvite />
      {history.length ? <Title>지난 릴레이</Title> : null}
      {history.map((past) => (
        <Row
          key={past.round_id}
          title={`${past.prompt_seq}. ${past.prompt}`}
          detail={past.guessed_correctly ? '맞혔어요' : '못 맞혔어요'}
          onPress={() => router.push({ pathname: '/rounds/[id]', params: { id: past.round_id } })}
        />
      ))}
      <Card>
        <Note>초대 코드</Note>
        <Title>{group.join_code}</Title>
        <Note>{`멤버 ${group.members.length}명: ${group.members.map((m) => m.nickname).join(', ')}`}</Note>
        <Button
          label="코드 보내기"
          kind="plain"
          onPress={() => Share.share({ message: `툭!에서 같이 그리자. "${group.name}" 그룹 코드: ${group.join_code}` })}
        />
      </Card>
      <Problem error={leave.error} />
      <Button label="그룹 나가기" kind="plain" disabled={leave.busy} onPress={confirmLeave} />
    </Screen>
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

function Waiting({ group }: { group: Group }) {
  if (group.next_open_at) {
    return (
      <Card>
        <Title>다음 제시어를 기다려요</Title>
        <Body>{`${time(group.next_open_at)}에 열려요.`}</Body>
      </Card>
    );
  }
  return (
    <Card>
      <Title>친구를 초대해요</Title>
      <Body>두 명부터 시작할 수 있어요. 아래 코드를 친구에게 보내 주세요.</Body>
    </Card>
  );
}

function Progress({ round }: { round: Round }) {
  const mine = round.my_turn;
  const active = round.steps.find((s) => s.status === 'ACTIVE');
  return (
    <Card>
      <Title>{mine?.status === 'ACTIVE' ? '네 차례야!' : `${active?.nickname ?? '친구'}님이 하는 중`}</Title>
      {round.steps.map((step) => (
        <Body key={step.position}>{`${step.position}. ${step.nickname} · ${STATUS[step.status]}`}</Body>
      ))}
      {!mine ? <Note>이번 릴레이는 구경하고 다음부터 함께해요.</Note> : null}
      {mine?.status === 'ACTIVE' ? (
        <Button
          label="시작하기"
          onPress={() => router.push({ pathname: '/turns/[id]', params: { id: mine.turn_id } })}
        />
      ) : null}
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
