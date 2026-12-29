import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Comments } from '@/components/Comments';
import { Flipbook } from '@/components/Flipbook';
import { Body, Drawing, Loading, Note, Problem, Screen, Title } from '@/components/ui';
import { api, type Role } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { HAND, INK } from '@/theme';

const DID: Record<Role, string> = { HINT: '힌트', DRAW: '그림', DESCRIBE: '설명', GUESS: '정답 맞히기' };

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
    { label: `${result.prompt_seq}번 제시어`, content: <Words>{result.prompt}</Words> },
    ...result.steps.map((step, i) => ({
      label: `${i + 1}. ${step.nickname} · ${DID[step.role]}`,
      content: step.drawing_url ? (
        <Drawing path={step.drawing_url} label={`${step.nickname}님의 그림`} />
      ) : (
        <Words>{step.text}</Words>
      ),
    })),
    {
      label: '결과',
      content: (
        <View style={styles.end}>
          <Note>처음 제시어</Note>
          <Title>{result.prompt}</Title>
          <Note>마지막 답</Note>
          <Title>{result.steps.at(-1)?.text}</Title>
          <Body>{result.guessed_correctly ? '마지막까지 잘 전해졌어요!' : '중간에 다른 이야기가 됐어요.'}</Body>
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
