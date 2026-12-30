import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { Reaction } from '@/components/Comments';
import { SketchPage } from '@/components/sketch';
import { Card, Drawing, Note, Problem, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api, type Profile } from '@/lib/api';
import { madeIn, type Post } from '@/lib/social';
import { time } from '@/lib/time';
import { CRAYON, HAND, INK, SOFT } from '@/theme';

export const openPerson = (user: Profile) => router.push({ pathname: '/people/[id]', params: { id: user.user_id } });
const openPost = (post: Post) => router.push({ pathname: '/posts/[id]', params: { id: post.id } });

export const postLabel = (post: Post) =>
  post.drawn_by ? t.people.portraitBy(post.drawn_by.nickname) : post.prompt ? t.profile.drawingOf(post.prompt) : t.common.drawingBy(post.user.nickname);

/** 그린 사람과 올린 시각. 누르면 그 사람의 페이지로 간다. */
export function PostBy({ post }: { post: Post }) {
  return (
    <Pressable accessibilityRole="button" onPress={() => openPerson(post.user)} style={({ pressed }) => [styles.by, pressed && { opacity: 0.6 }]}>
      <Avatar person={post.user} index={0} size={40} />
      <View style={styles.words}>
        <Text style={styles.name}>{post.user.nickname}</Text>
        <Text style={styles.small}>{time(post.created_at)}</Text>
      </View>
    </Pressable>
  );
}

/** 무엇을 어디에서 그렸는지. 내 그룹이 아직 하지 않은 제시어는 정답이 새지 않게 가려져 온다. */
export const PostCaption = ({ post }: { post: Post }) => (
  <>
    <Text style={styles.prompt}>{post.prompt ?? t.post.secret}</Text>
    <Note>{post.prompt ? madeIn(post) : t.post.secretWhy}</Note>
  </>
);

/** 메인에 놓이는 그림 한 장. */
export function PostCard({ post, onChange }: { post: Post; onChange: () => Promise<void> }) {
  return (
    <Card>
      <PostBy post={post} />
      <Pressable accessibilityRole="button" accessibilityLabel={postLabel(post)} onPress={() => openPost(post)}>
        <SketchPage>
          <Drawing path={post.image_url} label={postLabel(post)} />
        </SketchPage>
      </Pressable>
      <View style={styles.reactions}>
        <PostLike post={post} onChange={onChange} />
        <Reaction
          icon="bubble"
          count={post.comment_count}
          label={post.comment_count ? t.comments.count(post.comment_count) : t.comments.title}
          onPress={() => openPost(post)}
        />
      </View>
      <PostCaption post={post} />
    </Card>
  );
}

export function PostLike({ post, onChange }: { post: Post; onChange: () => Promise<void> }) {
  const { error, run } = useAction();
  // 서버의 답을 기다리는 동안 누른 대로 먼저 보여 준다.
  const [pressed, setPressed] = useState<boolean | null>(null);
  const on = pressed ?? post.liked;
  const count = post.likes + Number(on) - Number(post.liked);
  const press = () =>
    run(async () => {
      setPressed(!on);
      try {
        await api.likePost(post.id, !on);
        await onChange();
      } finally {
        setPressed(null);
      }
    });
  return (
    <>
      <Reaction
        icon="thumb"
        fill={on ? CRAYON.yellow : undefined}
        count={count}
        label={count ? `${t.comments.like}, ${t.comments.likes(count)}` : t.comments.like}
        selected={on}
        onPress={press}
      />
      <Problem error={error} />
    </>
  );
}

/** 그림을 한 줄에 세 장씩 작게 보여 준다. */
export function PostGrid({ posts }: { posts: Post[] }) {
  return (
    <View style={styles.grid}>
      {posts.map((post) => (
        <Pressable
          key={post.id}
          accessibilityRole="button"
          accessibilityLabel={postLabel(post)}
          onPress={() => openPost(post)}
          style={({ pressed }) => [styles.cell, pressed && { opacity: 0.6 }]}
        >
          <SketchPage scale={0.5}>
            <Drawing path={post.image_url} label={postLabel(post)} />
          </SketchPage>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  by: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  words: { flex: 1 },
  name: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, lineHeight: 25, color: INK },
  small: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 15, color: SOFT },
  prompt: { fontFamily: HAND, letterSpacing: -1, fontSize: 23, lineHeight: 29, color: INK },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: '4%', rowGap: 12 },
  cell: { width: '30.6%' },
});
