import { PersonRow } from '@/components/Avatars';
import { Card, Loading, Note, Problem, Screen, TextButton, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

/** 내가 차단한 사람들. */
export default function Blocks() {
  const { data, error, reload, refresh, refreshing } = useLoad(api.blocks);
  const { busy, error: failed, run } = useAction();
  if (!data && !error) return <Loading />;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <Problem error={error} onRetry={reload} />
      <Problem error={failed} />
      <Note>{data?.length === 0 ? t.safety.listEmpty : t.safety.unblockNote}</Note>
      {data?.length ? (
        <Card>
          {data.map((person, i) => (
            <PersonRow key={person.user_id} person={person} index={i}>
              <TextButton
                label={t.safety.unblock}
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    await api.unblock(person.user_id);
                    await reload();
                  })
                }
              />
            </PersonRow>
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}
