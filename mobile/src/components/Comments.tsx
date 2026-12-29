import * as Crypto from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { Button, Card, Field, Note, Problem, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';
import { HAND, INK, SOFT } from '@/theme';

/** 완성된 릴레이의 댓글. */
export function Comments({ roundId }: { roundId: string }) {
  const { profile } = useSession();
  const { data: comments, error, reload } = useLoad(useCallback(() => api.comments(roundId), [roundId]));
  const { busy, error: failed, run } = useAction();
  const [text, setText] = useState('');
  // 응답을 못 받아 다시 보내도 댓글이 두 번 달리지 않게 같은 ID를 쓴다.
  const id = useRef(Crypto.randomUUID());

  const send = () =>
    run(async () => {
      await api.addComment(roundId, id.current, text);
      id.current = Crypto.randomUUID();
      setText('');
      await reload();
    });
  const remove = (commentId: string) =>
    Alert.alert(t.comments.ask, undefined, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.comments.remove,
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await api.removeComment(commentId);
            await reload();
          }),
      },
    ]);
  const people = [...new Set(comments?.map((c) => c.user_id))];

  return (
    <>
      <Title>{comments?.length ? t.comments.count(comments.length) : t.comments.title}</Title>
      <Card>
        <Problem error={error} onRetry={reload} />
        {comments?.length === 0 ? <Note>{t.comments.empty}</Note> : null}
        {comments?.map((comment) => {
          const mine = comment.user_id === profile?.user_id;
          return (
            <View key={comment.id} style={styles.comment}>
              <Avatar person={comment} index={people.indexOf(comment.user_id)} size={34} />
              <View style={styles.words}>
                <Text style={styles.name}>{`${comment.nickname}  ${time(comment.created_at)}`}</Text>
                <Text style={styles.body}>{comment.body}</Text>
              </View>
              {mine ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t.comments.removeMine} hitSlop={12} onPress={() => remove(comment.id)}>
                  <Text style={styles.name}>{t.comments.remove}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
        <Field value={text} onChangeText={setText} placeholder={t.comments.placeholder} maxLength={200} returnKeyType="send" onSubmitEditing={() => text.trim() && send()} />
        <Problem error={failed} />
        <Button label={t.comments.add} disabled={busy || !text.trim()} onPress={send} />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  comment: { flexDirection: 'row', gap: 10, paddingVertical: 4 },
  words: { flex: 1 },
  name: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 15, color: SOFT },
  body: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 20, lineHeight: 26, color: INK },
});
