import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { PersonRow } from '@/components/Avatars';
import { Flipbook } from '@/components/Flipbook';
import { SketchBox, SketchPage } from '@/components/sketch';
import { StrokesImage } from '@/components/StrokesImage';
import { Body, Button, Card, Drawing, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { api } from '@/lib/api';
import { GAMES, type GameEntry, type GameFeedback, type GameResult, type GameView } from '@/lib/games';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';
import { CRAYON, HAND, INK } from '@/theme';

type Send = (kind: GameFeedback['kind'], value: string) => void;

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: game, error, reload, refresh, refreshing } = useLoad(useCallback(() => api.game(id), [id]));
  const { busy, error: failed, run } = useAction();

  if (!game) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const act = (work: () => Promise<unknown>) =>
    run(async () => {
      try {
        await work();
      } finally {
        await reload();
      }
    });
  const send: Send = (kind, value) => act(() => api.sendGameFeedback(id, kind, value));
  return (
    // 투표에서 결과로 넘어가면 맨 위부터 보이도록 새로 그린다.
    <Screen key={game.status} onRefresh={refresh} refreshing={refreshing}>
      <Stack.Screen options={{ title: GAMES[game.mode].name }} />
      <Card>
        <Note>{game.keyword ? `오늘의 제시어 · ${game.category}` : game.liar_hint ? '너는 라이어! 힌트는' : `제시어 · ${game.category}`}</Note>
        <Title>{game.keyword ?? game.liar_hint ?? '? ? ?'}</Title>
        {game.result ? null : <Note>{GAMES[game.mode].how}</Note>}
      </Card>
      <Problem error={failed ?? error} />
      {game.status === 'OPEN' ? <Playing game={game} busy={busy} onSkip={() => act(() => api.skipGame(id))} /> : null}
      {game.ballot ? <Ballot game={game} ballot={game.ballot} busy={busy} onVote={(candidate) => act(() => api.voteGame(id, candidate))} onReport={send} /> : null}
      {game.result ? <Result game={game} result={game.result} busy={busy} onSend={send} /> : null}
    </Screen>
  );
}

const PLAYER = { WAITING: '기다리는 중', ACTIVE: '그리는 중', SUBMITTED: '완료', SKIPPED: '이번엔 쉬어요' };

function Playing({ game, busy, onSkip }: { game: GameView; busy: boolean; onSkip: () => void }) {
  const { me } = game;
  const mine = me?.status === 'ACTIVE';
  const skip = () =>
    Alert.alert('이번 게임은 쉴까요?', '다음 게임에는 다시 함께할 수 있어요.', [
      { text: '취소', style: 'cancel' },
      { text: '쉬기', onPress: onSkip },
    ]);
  return (
    <>
      {me?.status === 'SUBMITTED' && (me.drawing_url || game.canvas) ? (
        <SketchPage style={styles.page}>
          <Note>{game.mode === 'CHALLENGE' ? '내 차례까지 그린 그림' : '내가 그린 그림'}</Note>
          {me.drawing_url ? <Drawing path={me.drawing_url} label="내가 그린 그림" /> : <StrokesImage strokes={game.canvas!} label="내 차례까지 그린 그림" />}
        </SketchPage>
      ) : null}
      <Card>
        <Title>{mine ? '네 차례야!' : me?.status === 'SUBMITTED' ? '잘 그렸어요!' : '친구들이 그리는 중'}</Title>
        <Note>
          {mine
            ? `${time(me.turn_deadline ?? game.submit_deadline)}까지 그려 주세요.`
            : game.mode === 'CHALLENGE'
              ? '한 사람씩 이어 그려요. 모두 그리면 완성작이 공개돼요.'
              : `모두 그리거나 ${time(game.submit_deadline)}이 되면 투표를 시작해요.`}
        </Note>
        {game.players.map((player, i) => (
          <PersonRow key={player.user_id} person={player} index={i} strong={game.mode === 'CHALLENGE' && player.status === 'ACTIVE'}>
            {PLAYER[player.status]}
          </PersonRow>
        ))}
        {me ? null : <Note>이번 게임은 구경하고 다음부터 함께해요.</Note>}
        {mine ? <Button label={me.started ? '이어서 그리기' : '그리러 가기'} onPress={() => router.push({ pathname: '/games/[id]/draw', params: { id: game.session_id } })} /> : null}
        {(mine && !me.started) || me?.status === 'WAITING' ? <TextButton label="이번 게임 쉬기" disabled={busy} onPress={skip} /> : null}
      </Card>
    </>
  );
}

interface BallotProps {
  game: GameView;
  ballot: NonNullable<GameView['ballot']>;
  busy: boolean;
  onVote: (candidate: string) => void;
  onReport: Send;
}

function Ballot({ game, ballot, busy, onVote, onReport }: BallotProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const width = (useWindowDimensions().width - 36 - 12) / 2;
  const canVote = game.me?.status === 'SUBMITTED' && !ballot.voted_for;
  const picked = ballot.voted_for ?? chosen;
  const report = (candidate: string) =>
    Alert.alert('이 그림을 신고할까요?', '불편한 그림이면 알려 주세요. 누가 신고했는지는 보이지 않아요.', [
      { text: '취소', style: 'cancel' },
      { text: '신고하기', style: 'destructive', onPress: () => onReport('REPORT', candidate) },
    ]);
  return (
    <>
      <View>
        <Title>{game.mode === 'LIAR' ? '누가 라이어일까?' : '어떤 그림이 제일 좋아?'}</Title>
        <Note>{`누가 그렸는지는 끝나면 공개돼요 · ${ballot.voted}/${ballot.voters}명 투표`}</Note>
        {game.vote_deadline ? <Note>{`${time(game.vote_deadline)}에 마감해요.`}</Note> : null}
      </View>
      <View style={styles.grid}>
        {ballot.candidates.map((candidate, i) => {
          const reported = game.feedback.some((f) => f.kind === 'REPORT' && f.value === candidate.id);
          const on = picked === candidate.id;
          return (
            <View key={candidate.id} style={{ width }}>
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel={`${i + 1}번 그림${candidate.mine ? ', 내 그림' : ''}`}
                accessibilityState={{ checked: on, disabled: !canVote || candidate.mine }}
                disabled={!canVote || candidate.mine}
                onPress={() => setChosen(candidate.id)}
              >
                <SketchBox fill={on ? CRAYON.yellow : 'white'} lineWidth={on ? 3.2 : 1.4} radius={14} style={styles.candidate}>
                  <Drawing path={candidate.drawing_url} label={`${i + 1}번 그림`} />
                  <Text style={styles.number}>{candidate.mine ? '내 그림' : `${i + 1}번`}</Text>
                </SketchBox>
              </Pressable>
              {candidate.mine ? null : <TextButton label={reported ? '신고했어요' : '신고'} disabled={busy || reported} onPress={() => report(candidate.id)} />}
            </View>
          );
        })}
      </View>
      {canVote ? <Button label="이 그림에 투표하기" disabled={busy || !chosen} onPress={() => chosen && onVote(chosen)} /> : null}
      <Note>{canVote ? '한 번 투표하면 바꿀 수 없어요.' : ballot.voted_for ? '투표했어요! 결과를 기다려요.' : '그림을 낸 친구만 투표할 수 있어요.'}</Note>
    </>
  );
}

interface ResultProps {
  game: GameView;
  result: GameResult;
  busy: boolean;
  onSend: Send;
}

function Result(props: ResultProps) {
  const { game, result } = props;
  const share = () => router.push({ pathname: '/games/[id]/share', params: { id: game.session_id } });
  const canShare = game.status === 'COMPLETED' || result.entries.some((e) => e.mine && e.drawing_url);
  return (
    <>
      {game.status === 'INCOMPLETE' ? (
        <Card>
          <Title>이번엔 완성하지 못했어요</Title>
          <Note>함께한 친구가 모자랐어요. 내일 다시 해 봐요!</Note>
        </Card>
      ) : null}
      {game.mode === 'BATTLE' ? <BattleResult {...props} /> : game.mode === 'CHALLENGE' ? <ChallengeResult {...props} /> : <LiarResult {...props} />}
      {canShare ? <Button label="카드로 공유하기" onPress={share} /> : null}
    </>
  );
}

/** 툭AI의 한마디와, 그 말에 공감하는지 묻는 버튼. */
function AiWords({ game, result, busy, onSend, score = false }: ResultProps & { score?: boolean }) {
  const { ai } = result;
  if (!ai) return null;
  const answer = game.feedback.find((f) => f.kind === 'AI')?.value;
  return (
    <SketchBox fill={CRAYON.blue} style={styles.ai}>
      <Note>{score ? '툭AI의 점수' : '툭AI의 픽'}</Note>
      {ai.state === 'DONE' ? (
        <>
          {score ? <Text style={styles.score}>{`${ai.score}점`}</Text> : null}
          <Body>{`“${ai.comment}”`}</Body>
          {answer ? (
            <Note>{answer === 'AGREE' ? '인정했어요!' : '툭AI가 더 공부해 올게요.'}</Note>
          ) : (
            <View style={styles.answers}>
              <TextButton label="인정!" disabled={busy} onPress={() => onSend('AI', 'AGREE')} />
              <TextButton label="에이, 아니지" disabled={busy} onPress={() => onSend('AI', 'DISAGREE')} />
            </View>
          )}
        </>
      ) : (
        <Body>
          {ai.state === 'WAITING'
            ? '툭AI가 그림을 보고 있어요…'
            : ai.state === 'NO_CONSENT'
              ? '모두가 동의한 판에만 봐요. 이번엔 쉬었어요.'
              : '툭AI가 오늘은 쉬어요.'}
        </Body>
      )}
    </SketchBox>
  );
}

function BattleResult(props: ResultProps) {
  const { result } = props;
  const winners = result.entries.filter((e) => e.winner);
  const rest = result.entries.filter((e) => !e.winner).sort((a, b) => b.total - a.total);
  return (
    <>
      {winners.length ? <Title>{winners.length > 1 ? '오늘은 공동 우승!' : '오늘의 우승!'}</Title> : null}
      {winners.map((entry) => (
        <BattleEntry key={entry.id} entry={entry} />
      ))}
      <AiWords {...props} />
      {rest.map((entry) => (
        <BattleEntry key={entry.id} entry={entry} />
      ))}
    </>
  );
}

function BattleEntry({ entry }: { entry: GameEntry }) {
  const badges = [entry.winner && '우승', entry.friends_choice && '친구들의 픽', entry.ai_pick && '툭AI의 픽'].filter(Boolean).join(' · ');
  return (
    <SketchPage style={styles.page}>
      <Body>{entry.mine ? `${entry.nickname} (나)` : entry.nickname}</Body>
      {entry.drawing_url ? <Drawing path={entry.drawing_url} label={`${entry.nickname}님의 그림`} /> : <Note>지운 그림이에요.</Note>}
      <Note>{[badges, `친구 ${entry.human}표${entry.ai ? ` + 툭AI ${entry.ai}표` : ''}`].filter(Boolean).join(' · ')}</Note>
    </SketchPage>
  );
}

function ChallengeResult(props: ResultProps) {
  const { game, result } = props;
  const size = useWindowDimensions().width - 36;
  const { entries } = result;
  if (!entries.length) return null;
  const upTo = (i: number) => entries.slice(0, i + 1).flatMap((e) => e.strokes ?? []);
  const pages = entries.map((entry, i) => ({
    label: `${i + 1}. ${entry.nickname}의 4초`,
    content: <StrokesImage strokes={upTo(i)} label={`${entry.nickname}님까지 그린 그림`} />,
  }));
  return (
    <>
      <SketchPage style={styles.page}>
        <Body>{game.status === 'COMPLETED' ? `${entries.length}명이 ${entries.length * game.draw_seconds}초 만에 완성!` : '여기까지 그렸어요'}</Body>
        <StrokesImage strokes={upTo(entries.length - 1)} label="함께 그린 그림" size={1080} />
      </SketchPage>
      <AiWords {...props} score />
      {pages.length > 1 ? (
        <>
          <Title>이렇게 그렸어요</Title>
          <Flipbook size={size} pages={pages} />
        </>
      ) : null}
    </>
  );
}

const HINTS = [
  ['TOO_EASY', '너무 쉬웠어'],
  ['GOOD', '딱 좋았어'],
  ['TOO_HARD', '너무 어려웠어'],
];

function LiarResult({ game, result, busy, onSend }: ResultProps) {
  const liar = result.entries.find((e) => e.role === 'LIAR');
  const answered = game.feedback.some((f) => f.kind === 'HINT');
  return (
    <>
      {game.status === 'COMPLETED' ? (
        <Card>
          <Title>{result.liar_caught ? '라이어를 찾았다!' : '라이어의 승리!'}</Title>
          <Body>{`라이어는 ${liar?.nickname ?? '떠난 친구'}님이었어요.`}</Body>
          <Note>{`라이어가 받은 힌트: ${game.liar_hint}`}</Note>
        </Card>
      ) : null}
      {result.entries.map((entry) => (
        <SketchPage key={entry.id} style={styles.page}>
          <Body>{`${entry.nickname}${entry.mine ? ' (나)' : ''}${entry.role === 'LIAR' ? ' · 라이어' : ''}`}</Body>
          {entry.drawing_url ? <Drawing path={entry.drawing_url} label={`${entry.nickname}님의 그림`} /> : <Note>지운 그림이에요.</Note>}
          <Note>{`${entry.human}명이 의심했어요`}</Note>
        </SketchPage>
      ))}
      {game.status === 'COMPLETED' && game.me ? (
        <Card>
          <Note>{answered ? '알려 줘서 고마워요!' : '라이어 힌트는 어땠어요?'}</Note>
          {answered ? null : (
            <View style={styles.answers}>
              {HINTS.map(([value, label]) => (
                <TextButton key={value} label={label} disabled={busy} onPress={() => onSend('HINT', value)} />
              ))}
            </View>
          )}
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 10, paddingBottom: 10, gap: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  candidate: { padding: 8, gap: 4 },
  number: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: INK, textAlign: 'center' },
  ai: { paddingHorizontal: 18, paddingVertical: 14, gap: 4 },
  score: { fontFamily: HAND, letterSpacing: -2, fontSize: 52, lineHeight: 58, color: INK },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
});
