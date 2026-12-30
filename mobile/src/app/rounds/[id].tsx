import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { RelayResult } from '@/components/RelayResult';
import { Loading, Problem, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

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
      <RelayResult result={result} onChange={reload} />
    </Screen>
  );
}
