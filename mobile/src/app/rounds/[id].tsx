import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Comments } from '@/components/Comments';
import { Body, Card, Drawing, Loading, Note, Problem, Screen, Title } from '@/components/ui';
import { api, type Role } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

const DID: Record<Role, string> = { HINT: '힌트', DRAW: '그림', DESCRIBE: '설명', GUESS: '정답 맞히기' };

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
  return (
    <Screen>
      <Card>
        <Note>{`${result.prompt_seq}번 제시어`}</Note>
        <Title>{result.prompt}</Title>
        <Body>{result.guessed_correctly ? '마지막까지 잘 전해졌어요!' : '중간에 다른 이야기가 됐어요.'}</Body>
      </Card>
      {result.steps.map((step, i) => (
        <Card key={i}>
          <Note>{`${i + 1}. ${step.nickname} · ${DID[step.role]}`}</Note>
          {step.drawing_url ? (
            <Drawing path={step.drawing_url} label={`${step.nickname}님의 그림`} />
          ) : (
            <Title>{step.text}</Title>
          )}
        </Card>
      ))}
      <Comments roundId={id} />
    </Screen>
  );
}
