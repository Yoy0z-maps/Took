import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Decorator, toDrafts } from '@/components/Decorator';
import { Button, Drawing, Loading, Problem, Screen, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { type Draft, finished } from '@/lib/decorations';
import type { Post } from '@/lib/social';

/** 올린 스토리를 꾸민다. keep이 있으면 저장하면서 하이라이트로 남긴다. */
export default function DecorateStory() {
  const { id, keep } = useLocalSearchParams<{ id: string; keep?: string }>();
  const [story, setStory] = useState<Post | null>(null);
  const [items, setItems] = useState<Draft[]>([]);
  const loading = useAction();
  const saving = useAction();

  // 고치는 동안 새로 불러오면 고치던 것이 사라지므로 한 번만 불러온다.
  const load = () =>
    loading.run(async () => {
      const post = await api.post(id);
      setItems(toDrafts(post.decorations));
      setStory(post);
    });
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!story) {
    return loading.error ? (
      <Screen>
        <Problem error={loading.error} onRetry={load} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const save = () =>
    saving.run(async () => {
      await api.decorate(id, finished(items));
      if (keep) await api.highlight(id, true);
      router.back();
    });
  return (
    <Screen>
      <Decorator items={items} onChange={setItems} locked={saving.busy}>
        <Drawing path={story.image_url} label={t.stories.mine} />
      </Decorator>
      <Problem error={saving.error} />
      <Button label={keep ? t.stories.keep : t.decorate.save} disabled={saving.busy} onPress={save} />
    </Screen>
  );
}
