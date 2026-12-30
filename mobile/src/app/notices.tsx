import { useEffect } from 'react';
import { Body, Card, Loading, Note, Problem, Screen, Title } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';

/** 운영자가 올린 공지. 열면 모두 읽은 것으로 한다. */
export default function Notices() {
  const { data: notices, error, reload, refresh, refreshing } = useLoad(api.notices);
  const newest = notices?.[0]?.id;
  useEffect(() => {
    if (newest) api.seeNotices().catch((e) => console.warn('공지를 읽은 것으로 하지 못했습니다.', e));
  }, [newest]);
  if (!notices && !error) return <Loading />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Problem error={error} onRetry={reload} />
      {notices?.length === 0 ? <Body>{t.app.noNotices}</Body> : null}
      {notices?.map((notice) => (
        <Card key={notice.id}>
          <Note>{time(notice.published_at)}</Note>
          <Title>{notice.title}</Title>
          <Body>{notice.body}</Body>
        </Card>
      ))}
    </Screen>
  );
}
