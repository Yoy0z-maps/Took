import * as Crypto from 'expo-crypto';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, Text, View, type TextInput } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { Doodle, type DOODLES } from '@/components/sketch';
import { Button, Card, Field, Note, Problem, TextButton, useAction } from '@/components/ui';
import { t } from '@/i18n';
import type { Comment, Report } from '@/lib/api';
import { openReport } from '@/lib/safety';
import { useSession } from '@/lib/session';
import { time } from '@/lib/time';
import { useLoad } from '@/lib/useLoad';
import { HAND, INK, SOFT } from '@/theme';

/** 처음에 보여 줄 최근 댓글의 수. */
const LATEST = 3;

/** 좋아요와 댓글 버튼에 쓰는, 그림과 숫자가 나란한 단추. */
export function Reaction({ icon, fill, count, label, selected, onPress }: ReactionProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.reaction, pressed && { transform: [{ scale: 0.9 }] }]}
    >
      <Doodle name={icon} fill={fill} size={32} />
      {count ? <Text style={styles.number}>{count}</Text> : null}
    </Pressable>
  );
}

interface ReactionProps {
  icon: keyof typeof DOODLES;
  fill?: string;
  count: number;
  label: string;
  selected?: boolean;
  onPress: () => void;
}

/** 댓글을 어디서 읽고 어디에 쓰는가. 다시 그려도 바뀌지 않게 useMemo로 감싼다. */
export interface CommentSource {
  load: () => Promise<Comment[]>;
  add: (id: string, text: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** 신고할 때 어떤 댓글인지. */
  kind: Report['kind'];
}

interface CommentsProps {
  source: CommentSource;
  /** 댓글 버튼 왼쪽에 놓을 좋아요 버튼. */
  like?: ReactNode;
  /** 내 그림이라 남의 댓글도 지울 수 있다. */
  owner?: boolean;
}

/** 댓글과 댓글 쓰는 칸. */
export function Comments({ source, like, owner = false }: CommentsProps) {
  const { profile } = useSession();
  const { data: comments, error, reload } = useLoad(source.load);
  const { busy, error: failed, run } = useAction();
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // 응답을 못 받아 다시 보내도 댓글이 두 번 달리지 않게 같은 ID를 쓴다.
  const id = useRef(Crypto.randomUUID());

  const send = () =>
    run(async () => {
      await source.add(id.current, text);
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
            await source.remove(commentId);
            await reload();
          }),
      },
    ]);
  const write = () => {
    // Android에서 뒤로 가기로 키보드만 닫으면 입력칸이 선택된 채로 남아, 다시 선택해도 키보드가 열리지 않는다.
    if (!input.current?.isFocused()) return input.current?.focus();
    if (Keyboard.isVisible()) return;
    input.current.blur();
    setTimeout(() => input.current?.focus(), 100);
  };
  const count = comments?.length ?? 0;
  const people = [...new Set(comments?.map((c) => c.user_id))];

  return (
    <>
      <View style={styles.reactions}>
        {like}
        <Reaction icon="bubble" count={count} label={count ? t.comments.count(count) : t.comments.title} onPress={write} />
      </View>
      <Card>
        <Problem error={error} onRetry={reload} />
        {comments?.length === 0 ? <Note>{t.comments.empty}</Note> : null}
        {count > LATEST && !all ? <TextButton label={t.comments.all(count)} onPress={() => setAll(true)} /> : null}
        {comments?.slice(all ? 0 : -LATEST).map((comment) => {
          const mine = comment.user_id === profile?.user_id;
          return (
            <View key={comment.id} style={styles.comment}>
              <Avatar person={comment} index={people.indexOf(comment.user_id)} size={34} />
              <View style={styles.words}>
                <Text style={styles.name}>{`${comment.nickname}  ${time(comment.created_at)}`}</Text>
                <Text style={styles.body}>{comment.body}</Text>
              </View>
              {mine ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${t.safety.report}, ${comment.nickname}`}
                  hitSlop={12}
                  onPress={() => openReport(source.kind, comment.id, comment)}
                >
                  <Text style={styles.name}>{t.safety.report}</Text>
                </Pressable>
              )}
              {mine || owner ? (
                <Pressable accessibilityRole="button" accessibilityLabel={mine ? t.comments.removeMine : t.comments.remove} hitSlop={12} onPress={() => remove(comment.id)}>
                  <Text style={styles.name}>{t.comments.remove}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
        <Field ref={input} value={text} onChangeText={setText} placeholder={t.comments.placeholder} maxLength={200} returnKeyType="send" onSubmitEditing={() => text.trim() && send()} />
        <Problem error={failed} />
        <Button label={t.comments.add} disabled={busy || !text.trim()} onPress={send} />
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, paddingHorizontal: 4 },
  reaction: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, minWidth: 44 },
  number: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  comment: { flexDirection: 'row', gap: 10, paddingVertical: 4 },
  words: { flex: 1 },
  name: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 15, color: SOFT },
  body: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 20, lineHeight: 26, color: INK },
});
