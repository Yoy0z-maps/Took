import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Comments } from '@/components/Comments';
import { Flipbook } from '@/components/Flipbook';
import { Body, Drawing, Loading, Note, Problem, Screen, Title } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { HAND, INK } from '@/theme';

const Words = ({ children }: { children: string | null }) => <Text style={styles.words}>{children}</Text>;

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const size = useWindowDimensions().width - 36;
  const { data: result, error, reload } = useLoad(useCallback(() => api.result(id), [id]));
  if (!result) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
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
    <Screen>
      <Flipbook size={size} pages={pages} />
      <Comments roundId={id} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  words: { fontFamily: HAND, letterSpacing: -1.4, fontSize: 38, lineHeight: 48, color: INK, textAlign: 'center' },
  end: { alignItems: 'center', gap: 6 },
});
