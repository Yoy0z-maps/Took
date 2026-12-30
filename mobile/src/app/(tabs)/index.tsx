import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { PostCard } from '@/components/Posts';
import { Body, Button, Card, Loading, Problem, Screen, TextButton, Title } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

const PAGE = 20;

/** 메인. 나와 친구들이 공유한 그림. */
export default function HomeTab() {
  const [limit, setLimit] = useState(PAGE);
  const load = useCallback(() => api.feed(limit), [limit]);
  const { data, error, reload, refresh, refreshing } = useLoad(load);
  if (!data && !error) return <Loading />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Problem error={error} onRetry={reload} />
      {data?.posts.map((post) => <PostCard key={post.id} post={post} onChange={reload} />)}
      {data?.posts.length === 0 ? (
        <Card>
          <Title>{t.feed.empty}</Title>
          <Body>{t.feed.how}</Body>
          <Button label={t.feed.findFriends} onPress={() => router.push('/friends')} />
        </Card>
      ) : null}
      {data?.more ? <TextButton label={t.feed.more} onPress={() => setLimit(limit + PAGE)} /> : null}
    </Screen>
  );
}
