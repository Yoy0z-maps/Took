import { useCallback, useState } from 'react';
import { PostGrid } from '@/components/Posts';
import { Loading, Note, Problem, Screen, TextButton } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

const PAGE = 30;

/** 친구가 그려 준 나. */
export default function Portraits() {
  const [limit, setLimit] = useState(PAGE);
  const { data, error, reload, refresh, refreshing } = useLoad(useCallback(() => api.portraits(limit), [limit]));
  if (!data && !error) return <Loading />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Problem error={error} onRetry={reload} />
      <Note>{data?.posts.length === 0 ? t.people.portraitsEmpty : t.people.portraitsNote}</Note>
      <PostGrid posts={data?.posts ?? []} />
      {data?.more ? <TextButton label={t.feed.more} onPress={() => setLimit(limit + PAGE)} /> : null}
    </Screen>
  );
}
