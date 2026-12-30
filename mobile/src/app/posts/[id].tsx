import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { Alert } from 'react-native';
import { Check } from '@/components/Agreements';
import { Comments } from '@/components/Comments';
import { PostBy, PostCaption, postLabel, PostLike } from '@/components/Posts';
import { SketchPage } from '@/components/sketch';
import { Card, Drawing, Loading, Note, Problem, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { openReport } from '@/lib/safety';
import { type Post, usePostComments } from '@/lib/social';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';

/** 그림 한 장. 친구가 그려 준 나는 나만 보므로 좋아요와 댓글이 없다. */
export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: post, error, reload } = useLoad(useCallback(() => api.post(id), [id]));
  const source = usePostComments(id);
  const { busy, error: failed, run } = useAction();
  if (!post) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const remove = (everywhere: boolean) =>
    run(async () => {
      await api.removePost(id, everywhere);
      router.back();
    });
  return (
    <Screen>
      <Problem error={error} onRetry={reload} />
      {post.drawn_by ? null : <PostBy post={post} />}
      <SketchPage>
        <Drawing path={post.image_url} label={postLabel(post)} />
      </SketchPage>
      {post.drawn_by ? (
        <>
          <Title>{t.people.portraitBy(post.drawn_by.nickname)}</Title>
          <Note>{`${time(post.created_at)} · ${t.people.portraitsNote}`}</Note>
        </>
      ) : (
        <>
          <PostCaption post={post} />
          {post.mine ? (
            <Card>
              <Check
                on={post.shared && !post.group_hidden}
                label={t.post.share}
                disabled={busy || post.group_hidden}
                onPress={() =>
                  run(async () => {
                    await api.sharePost(id, !post.shared);
                    await reload();
                  })
                }
              />
              {post.group_hidden ? <Note>{t.post.groupHidden}</Note> : null}
            </Card>
          ) : null}
          <Comments source={source} owner={post.mine} like={<PostLike post={post} onChange={reload} />} />
        </>
      )}
      <Problem error={failed} />
      {post.drawn_by || !post.mine ? <TextButton label={t.safety.report} onPress={() => openReport('POST', id, post.drawn_by ?? post.user)} /> : null}
      {post.mine ? <TextButton label={t.post.remove} disabled={busy} onPress={() => askRemove(post, remove)} /> : null}
    </Screen>
  );
}

/** 그룹에서 그린 그림이면 어디에서 지울지 고른다. */
function askRemove(post: Post, remove: (everywhere: boolean) => void) {
  if (post.drawn_by) {
    Alert.alert(t.post.askRemoveThis, t.post.removeMeans, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.comments.remove, style: 'destructive', onPress: () => remove(false) },
    ]);
    return;
  }
  Alert.alert(t.post.askRemove, t.post.removeMeans, [
    { text: t.common.cancel, style: 'cancel' },
    { text: t.post.onlyHere, onPress: () => remove(false) },
    { text: t.post.everywhere, style: 'destructive', onPress: () => remove(true) },
  ]);
}
