import { useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Comments, Reaction, type CommentSource } from '@/components/Comments';
import { Flipbook } from '@/components/Flipbook';
import { Body, Drawing, Note, Problem, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Result } from '@/lib/api';
import { openReport } from '@/lib/safety';
import { CRAYON, HAND, INK } from '@/theme';

const Words = ({ children }: { children: string | null }) => <Text style={styles.words}>{children}</Text>;

/** 완성된 릴레이. 스케치북을 넘겨 보고 좋아요와 댓글을 남긴다. */
export function RelayResult({ result, onChange }: { result: Result; onChange: () => Promise<void> }) {
  const size = useWindowDimensions().width - 36;
  const id = result.round_id;
  const [page, setPage] = useState(0);
  // 첫 장은 제시어다.
  const step = result.steps[page - 1];
  const source = useMemo<CommentSource>(
    () => ({ load: () => api.comments(id), add: (comment, text) => api.addComment(id, comment, text), remove: api.removeComment, kind: 'COMMENT' }),
    [id],
  );
  const pages = [
    { label: t.round.prompt(result.prompt_seq), content: <Words>{result.prompt}</Words> },
    ...result.steps.map((step, i) => ({
      label: `${i + 1}. ${step.nickname} · ${t.round.did[step.role]}`,
      content: step.drawing_url ? (
        <Drawing path={step.drawing_url} label={t.common.drawingBy(step.nickname)} />
      ) : (
        <Words>{step.text}</Words>
      ),
    })),
    {
      label: t.round.result,
      content: (
        <View style={styles.end}>
          <Note>{t.round.first}</Note>
          <Title>{result.prompt}</Title>
          <Note>{t.round.last}</Note>
          <Title>{result.steps.at(-1)?.text}</Title>
          <Body center>{result.guess_close ? t.round.close : result.guessed_correctly ? t.round.kept : t.round.changed}</Body>
        </View>
      ),
    },
  ];
  return (
    <>
      <Flipbook size={size} pages={pages} onTurn={setPage} />
      {step?.reportable ? (
        <TextButton label={t.safety.page} onPress={() => openReport('TURN', step.turn_id!, { user_id: step.user_id!, nickname: step.nickname })} />
      ) : null}
      <Comments source={source} like={result.like_count === undefined ? null : <Like result={result} onChange={onChange} />} />
    </>
  );
}

function Like({ result, onChange }: { result: Result; onChange: () => Promise<void> }) {
  const { error, run } = useAction();
  // 서버의 답을 기다리는 동안 누른 대로 먼저 보여 준다.
  const [pressed, setPressed] = useState<boolean | null>(null);
  const before = result.liked ?? false;
  const on = pressed ?? before;
  const count = (result.like_count ?? 0) + Number(on) - Number(before);

  const press = () =>
    run(async () => {
      setPressed(!on);
      try {
        await api.setLike(result.round_id, !on);
        await onChange();
      } finally {
        setPressed(null);
      }
    });
  return (
    <>
      <Reaction icon="thumb" fill={on ? CRAYON.yellow : undefined} count={count} label={count ? t.comments.likes(count) : t.comments.like} selected={on} onPress={press} />
      <Problem error={error} />
    </>
  );
}

const styles = StyleSheet.create({
  words: { fontFamily: HAND, letterSpacing: -1.4, fontSize: 38, lineHeight: 48, color: INK, textAlign: 'center' },
  end: { alignItems: 'center', gap: 6 },
});
