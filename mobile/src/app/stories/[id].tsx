import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Comments } from '@/components/Comments';
import { Decorations } from '@/components/Decorations';
import { usePageSize } from '@/components/Decorator';
import { PostBy } from '@/components/Posts';
import { SketchPage } from '@/components/sketch';
import { Body, Button, Drawing, Loading, Note, Problem, Screen, TextButton, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { useAge } from '@/lib/age';
import { api } from '@/lib/api';
import { openReport } from '@/lib/safety';
import { type Post, usePostComments } from '@/lib/social';
import { useLoad } from '@/lib/useLoad';
import { INK } from '@/theme';

/** 한 사람의 스토리. highlight가 있으면 페이지에 남긴 스토리를 그것부터 본다. */
export default function StoryScreen() {
  const { id: userId, highlight } = useLocalSearchParams<{ id: string; highlight?: string }>();
  const load = useCallback(
    async () => (highlight ? (await api.person(userId)).highlights : ((await api.stories()).find((p) => p.user.user_id === userId)?.stories ?? [])),
    [userId, highlight],
  );
  const size = usePageSize();
  const { data: stories, error, reload } = useLoad(load);
  // 새로 고쳐 앞의 것이 사라져도 보던 것을 계속 보도록 순서 대신 ID로 기억한다.
  const [at, setAt] = useState(highlight ?? null);
  // 처음에는 아직 안 본 것부터 보여 준다. 보는 동안 본 것으로 바뀌어도 자리를 옮기지 않는다.
  useEffect(() => {
    if (stories?.length && !stories.some((s) => s.id === at)) setAt((stories.find((s) => !s.seen) ?? stories[0]).id);
  }, [stories, at]);

  const index = stories?.findIndex((s) => s.id === at) ?? -1;
  if (!stories || (stories.length && index < 0)) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  if (!stories.length) {
    return (
      <Screen>
        <Body center>{t.stories.over}</Body>
      </Screen>
    );
  }
  const story = stories[index];
  const go = (step: number) => {
    const next = stories[index + step];
    if (next) setAt(next.id);
    else if (step > 0) router.back();
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: story.mine ? t.stories.mine : t.stories.of(story.user.nickname) }} />
      <View style={styles.bars}>
        {stories.map((s, i) => (
          <View key={s.id} style={[styles.bar, i <= index && styles.barOn]} />
        ))}
      </View>
      <PostBy post={story} />
      <View>
        <SketchPage>
          <Drawing key={story.id} path={story.image_url} label={t.common.drawingBy(story.user.nickname)} />
          <Decorations items={story.decorations} size={size} />
        </SketchPage>
        {/* 왼쪽 3분의 1은 이전, 나머지는 다음. */}
        <View style={styles.sides}>
          <Pressable accessibilityRole="button" accessibilityLabel={t.stories.previous} style={{ flex: 1 }} onPress={() => go(-1)} />
          <Pressable accessibilityRole="button" accessibilityLabel={t.stories.next} style={{ flex: 2 }} onPress={() => go(1)} />
        </View>
      </View>
      <Story key={story.id} story={story} reload={reload} />
    </Screen>
  );
}

function Story({ story, reload }: { story: Post; reload: () => Promise<void> }) {
  const source = usePostComments(story.id);
  const { busy, error, run } = useAction();
  const { gifs } = useAge();
  useEffect(() => {
    // 본 표시를 못 남겨도 스토리는 볼 수 있다.
    if (!story.seen) api.markSeen(story.id).catch((e) => console.warn('본 표시를 남기지 못했습니다.', e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = (work: () => Promise<void>) =>
    run(async () => {
      await work();
      await reload();
    });
  const ask = (title: string, message: string | undefined, yes: string, work: () => Promise<void>) =>
    Alert.alert(title, message, [
      { text: t.common.cancel, style: 'cancel' },
      { text: yes, style: 'destructive', onPress: () => save(work) },
    ]);
  const over = story.expires_at !== null && new Date(story.expires_at).getTime() <= Date.now();
  const decorate = (keep?: string) => router.push({ pathname: '/stories/decorate', params: { id: story.id, keep } });
  const drop = () => api.highlight(story.id, false);

  return (
    <>
      {gifs === 'ask' && story.decorations?.some((d) => d.kind === 'GIF') ? (
        <TextButton label={t.age.toSee} onPress={() => router.push('/settings/age')} />
      ) : null}
      {story.mine ? (
        <>
          <Note>{t.stories.views(story.views ?? 0)}</Note>
          <Button
            label={story.highlighted ? t.stories.unkeep : t.stories.keep}
            kind={story.highlighted ? 'plain' : 'main'}
            disabled={busy}
            onPress={() => {
              if (!story.highlighted) decorate('1');
              else if (over) ask(t.stories.askUnkeep, t.stories.unkeepMeans, t.stories.unkeep, drop);
              else save(drop);
            }}
          />
          {/* 남길 때는 꾸미는 화면을 거치므로, 남긴 뒤에 고치거나 남기지 않고 꾸밀 때 쓴다. */}
          <TextButton label={t.decorate.start} disabled={busy} onPress={() => decorate()} />
          <Problem error={error} />
        </>
      ) : null}
      <Comments source={source} owner={story.mine} />
      {story.mine ? (
        <TextButton
          label={t.stories.remove}
          disabled={busy}
          onPress={() => ask(t.stories.askRemove, t.post.removeMeans, t.comments.remove, () => api.removePost(story.id))}
        />
      ) : (
        <TextButton label={t.safety.report} onPress={() => openReport('POST', story.id, story.user)} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', gap: 5 },
  bar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: INK, opacity: 0.15 },
  barOn: { opacity: 0.8 },
  sides: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
});
