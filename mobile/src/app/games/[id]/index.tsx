import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { PersonRow } from '@/components/Avatars';
import { Flipbook } from '@/components/Flipbook';
import { SketchBox, SketchPage } from '@/components/sketch';
import { StrokesImage } from '@/components/StrokesImage';
import { Body, Button, Card, Drawing, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { howToPlay, type GameEntry, type GameFeedback, type GameResult, type GameView } from '@/lib/games';
import { openReport } from '@/lib/safety';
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
      <Stack.Screen options={{ title: t.modes[game.mode].name }} />
      <Card>
        <Note>{game.keyword ? t.play.prompt(game.category) : game.liar_hint ? t.game.liarHint : t.game.category(game.category)}</Note>
        <Title>{game.keyword ?? game.liar_hint ?? '? ? ?'}</Title>
        {game.result ? null : <Note>{howToPlay(game.mode, game.ai_judge)}</Note>}
      </Card>
      <Problem error={failed ?? error} />
      {game.status === 'OPEN' ? <Playing game={game} busy={busy} onSkip={() => act(() => api.skipGame(id))} /> : null}
      {game.ballot ? <Ballot game={game} ballot={game.ballot} busy={busy} onVote={(candidate) => act(() => api.voteGame(id, candidate))} /> : null}
      {game.result ? <Result game={game} result={game.result} busy={busy} onSend={send} /> : null}
    </Screen>
  );
}

function Playing({ game, busy, onSkip }: { game: GameView; busy: boolean; onSkip: () => void }) {
  const { me } = game;
  const mine = me?.status === 'ACTIVE';
  const skip = () =>
    Alert.alert(t.game.askSkip, t.game.skipMeans, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.game.skipYes, onPress: onSkip },
    ]);
  return (
    <>
      {me?.status === 'SUBMITTED' && (me.drawing_url || game.canvas) ? (
        <SketchPage style={styles.page}>
          <Note>{game.mode === 'CHALLENGE' ? t.game.untilMe : t.game.mine}</Note>
          {me.drawing_url ? <Drawing path={me.drawing_url} label={t.game.mine} /> : <StrokesImage strokes={game.canvas!} label={t.game.untilMe} />}
        </SketchPage>
      ) : null}
      <Card>
        <Title>{mine ? t.group.yourTurn : me?.status === 'SUBMITTED' ? t.game.wellDone : t.game.friendsDrawing}</Title>
        <Note>
          {mine
            ? t.game.drawBy(time(me.turn_deadline ?? game.submit_deadline))
            : game.mode === 'CHALLENGE'
              ? t.game.oneByOne
              : t.game.voteStarts(time(game.submit_deadline))}
        </Note>
        {game.players.map((player, i) => (
          <PersonRow key={player.user_id} person={player} index={i} strong={game.mode === 'CHALLENGE' && player.status === 'ACTIVE'}>
            {t.game.status[player.status]}
          </PersonRow>
        ))}
        {me ? null : <Note>{t.game.watching}</Note>}
        {mine ? <Button label={me.started ? t.game.keepDrawing : t.game.goDraw} onPress={() => router.push({ pathname: '/games/[id]/draw', params: { id: game.session_id } })} /> : null}
        {(mine && !me.started) || me?.status === 'WAITING' ? <TextButton label={t.game.skip} disabled={busy} onPress={skip} /> : null}
      </Card>
    </>
  );
}

interface BallotProps {
  game: GameView;
  ballot: NonNullable<GameView['ballot']>;
  busy: boolean;
  onVote: (candidate: string) => void;
}

function Ballot({ game, ballot, busy, onVote }: BallotProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const width = (useWindowDimensions().width - 36 - 12) / 2;
  const canVote = game.me?.status === 'SUBMITTED' && !ballot.voted_for;
  const picked = ballot.voted_for ?? chosen;
  return (
    <>
      <View>
        <Title>{game.mode === 'LIAR' ? t.game.whoLiar : t.game.whichBest}</Title>
        <Note>{t.game.votes(ballot.voted, ballot.voters)}</Note>
        {game.vote_deadline ? <Note>{t.game.closes(time(game.vote_deadline))}</Note> : null}
      </View>
      <View style={styles.grid}>
        {ballot.candidates.map((candidate, i) => {
          const reported = game.feedback.some((f) => f.kind === 'REPORT' && f.value === candidate.id);
          const on = picked === candidate.id;
          return (
            <View key={candidate.id} style={{ width }}>
              <Pressable
                accessibilityRole="radio"
                accessibilityLabel={`${t.game.drawingNo(i + 1)}${candidate.mine ? `, ${t.game.myDrawing}` : ''}`}
                accessibilityState={{ checked: on, disabled: !canVote || candidate.mine }}
                disabled={!canVote || candidate.mine}
                onPress={() => setChosen(candidate.id)}
              >
                <SketchBox fill={on ? CRAYON.yellow : 'white'} lineWidth={on ? 3.2 : 1.4} radius={14} style={styles.candidate}>
                  <Drawing path={candidate.drawing_url} label={t.game.drawingNo(i + 1)} />
                  <Text style={styles.number}>{candidate.mine ? t.game.myDrawing : t.game.number(i + 1)}</Text>
                </SketchBox>
              </Pressable>
              {candidate.mine ? null : <TextButton label={reported ? t.game.reported : t.safety.report} disabled={busy || reported} onPress={() => openReport('GAME', candidate.id)} />}
            </View>
          );
        })}
      </View>
      {canVote ? <Button label={t.game.vote} disabled={busy || !chosen} onPress={() => chosen && onVote(chosen)} /> : null}
      <Note>{canVote ? t.game.voteOnce : ballot.voted_for ? t.game.voted : t.game.onlyDrawers}</Note>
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
          <Title>{t.game.incomplete}</Title>
          <Note>{t.game.incompleteWhy}</Note>
        </Card>
      ) : null}
      {game.mode === 'BATTLE' ? <BattleResult {...props} /> : game.mode === 'CHALLENGE' ? <ChallengeResult {...props} /> : <LiarResult {...props} />}
      {canShare ? <Button label={t.game.share} onPress={share} /> : null}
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
      <Note>{score ? t.game.aiScore : t.game.aiPick}</Note>
      {ai.state === 'DONE' ? (
        <>
          {score ? <Text style={styles.score}>{t.game.points(ai.score ?? 0)}</Text> : null}
          <Body>{t.game.quote(ai.comment ?? '')}</Body>
          {answer ? (
            <Note>{answer === 'AGREE' ? t.game.agreed : t.game.disagreed}</Note>
          ) : (
            <View style={styles.answers}>
              <TextButton label={t.game.agree} disabled={busy} onPress={() => onSend('AI', 'AGREE')} />
              <TextButton label={t.game.disagree} disabled={busy} onPress={() => onSend('AI', 'DISAGREE')} />
            </View>
          )}
        </>
      ) : (
        <Body>
          {ai.state === 'WAITING'
            ? t.game.aiLooking
            : ai.state === 'NO_CONSENT'
              ? t.game.aiNoConsent
              : t.game.aiResting}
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
      {winners.length ? <Title>{winners.length > 1 ? t.game.winners : t.game.winner}</Title> : null}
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

/** 지우거나 가린 그림에는 신고할 것이 없다. */
function ReportEntry({ entry }: { entry: GameEntry }) {
  if (entry.mine || entry.hidden || !(entry.drawing_url || entry.strokes?.length)) return null;
  return <TextButton label={t.safety.report} onPress={() => openReport('GAME', entry.id, entry)} />;
}

function BattleEntry({ entry }: { entry: GameEntry }) {
  const badges = [entry.winner && t.game.win, entry.friends_choice && t.game.friendsPick, entry.ai_pick && t.game.aiPick].filter(Boolean).join(' · ');
  return (
    <SketchPage style={styles.page}>
      <Body>{entry.mine ? t.game.me(entry.nickname) : entry.nickname}</Body>
      {entry.drawing_url ? <Drawing path={entry.drawing_url} label={t.common.drawingBy(entry.nickname)} /> : <Note>{entry.hidden ? t.safety.hidden : t.common.deletedDrawing}</Note>}
      <Note>{[badges, t.game.friendVotes(entry.human, entry.ai)].filter(Boolean).join(' · ')}</Note>
      <ReportEntry entry={entry} />
    </SketchPage>
  );
}

function ChallengeResult(props: ResultProps) {
  const { game, result } = props;
  const size = useWindowDimensions().width - 36;
  const { entries } = result;
  const [page, setPage] = useState(0);
  if (!entries.length) return null;
  const upTo = (i: number) => entries.slice(0, i + 1).flatMap((e) => e.strokes ?? []);
  const pages = entries.map((entry, i) => ({
    label: t.game.fourSecondsOf(i + 1, entry.nickname),
    content: <StrokesImage strokes={upTo(i)} label={t.game.upTo(entry.nickname)} />,
  }));
  return (
    <>
      <SketchPage style={styles.page}>
        <Body>{game.status === 'COMPLETED' ? t.game.madeIn(entries.length, entries.length * game.draw_seconds) : t.game.soFar}</Body>
        <StrokesImage strokes={upTo(entries.length - 1)} label={t.game.together} size={1080} />
      </SketchPage>
      <AiWords {...props} score />
      {pages.length > 1 ? (
        <>
          <Title>{t.game.howDrawn}</Title>
          <Flipbook size={size} pages={pages} onTurn={setPage} />
          {entries[page] ? <ReportEntry entry={entries[page]} /> : null}
        </>
      ) : null}
    </>
  );
}

const HINTS = [
  ['TOO_EASY', t.game.tooEasy],
  ['GOOD', t.game.justRight],
  ['TOO_HARD', t.game.tooHard],
];

function LiarResult({ game, result, busy, onSend }: ResultProps) {
  const liar = result.entries.find((e) => e.role === 'LIAR');
  const answered = game.feedback.some((f) => f.kind === 'HINT');
  return (
    <>
      {game.status === 'COMPLETED' ? (
        <Card>
          <Title>{result.liar_caught ? t.game.caught : t.game.escaped}</Title>
          <Body>{t.game.liarWas(liar?.nickname ?? t.game.leftFriend)}</Body>
          <Note>{t.game.hintWas(game.liar_hint ?? '')}</Note>
        </Card>
      ) : null}
      {result.entries.map((entry) => (
        <SketchPage key={entry.id} style={styles.page}>
          <Body>{`${entry.mine ? t.game.me(entry.nickname) : entry.nickname}${entry.role === 'LIAR' ? ` · ${t.game.liar}` : ''}`}</Body>
          {entry.drawing_url ? <Drawing path={entry.drawing_url} label={t.common.drawingBy(entry.nickname)} /> : <Note>{entry.hidden ? t.safety.hidden : t.common.deletedDrawing}</Note>}
          <Note>{t.game.suspected(entry.human)}</Note>
          <ReportEntry entry={entry} />
        </SketchPage>
      ))}
      {game.status === 'COMPLETED' && game.me ? (
        <Card>
          <Note>{answered ? t.game.thanks : t.game.askHint}</Note>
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
