import { router, Stack, Tabs } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { PostGrid } from '@/components/Posts';
import { Doodle, type DOODLES } from '@/components/sketch';
import { Highlights } from '@/components/Stories';
import { Button, Card, Loading, Note, Problem, Row, Screen, TextButton, Title, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { askBlock, openReport } from '@/lib/safety';
import type { PersonPage as Page } from '@/lib/social';
import { useLoad } from '@/lib/useLoad';
import { HAND, INK, RED } from '@/theme';

const PAGE = 30;

/** 나나 친구의 페이지. 친구가 아니면 이름과 친구 수만 보인다. */
export function PersonPage({ userId }: { userId: string }) {
  const [limit, setLimit] = useState(PAGE);
  const load = useCallback(async () => {
    const [person, drawings] = await Promise.all([api.person(userId), api.postsOf(userId, limit)]);
    return { person, drawings };
  }, [userId, limit]);
  const { data, error, reload, refresh, refreshing } = useLoad(load);
  if (!data) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  const { person, drawings } = data;
  const { mine, relation } = person;
  const open = mine || relation === 'FRIENDS';
  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {mine ? <Tabs.Screen options={{ headerRight: () => <MyButtons unread={mine.unread_notices > 0} /> }} /> : <Stack.Screen options={{ title: person.nickname }} />}
      <Problem error={error} onRetry={reload} />
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={t.home.changePhoto} disabled={!mine} onPress={() => router.push('/settings/profile')}>
          <Avatar person={person} index={0} size={96} />
        </Pressable>
        <View style={styles.words}>
          <Title>{person.nickname}</Title>
          <View style={styles.counts}>
            <Pressable accessibilityRole={mine ? 'button' : undefined} disabled={!mine} hitSlop={10} onPress={() => router.push('/friends')}>
              <Text style={[styles.count, mine && styles.link]}>{t.people.friends(person.friend_count)}</Text>
            </Pressable>
            {open ? <Text style={styles.count}>{t.people.drawings(person.post_count)}</Text> : null}
          </View>
        </View>
      </View>
      {mine?.requests ? <Row title={t.friends.received} detail={t.friends.receivedCount(mine.requests)} onPress={() => router.push('/friends')} /> : null}
      {mine ? null : <Friendship person={person} reload={reload} />}
      <Highlights userId={userId} posts={person.highlights} />
      {mine ? <Row title={t.people.portraits} detail={mine.portraits ? t.people.drawings(mine.portraits) : t.people.portraitsNote} onPress={() => router.push('/portraits')} /> : null}
      {open && !drawings.posts.length ? <Note>{mine ? t.people.myEmpty : t.people.empty}</Note> : null}
      <PostGrid posts={drawings.posts} />
      {drawings.more ? <TextButton label={t.feed.more} onPress={() => setLimit(limit + PAGE)} /> : null}
      {relation === 'FRIENDS' ? <Unfriend person={person} reload={reload} /> : null}
      {mine ? null : <Safety person={person} reload={reload} />}
    </Screen>
  );
}

function MyButtons({ unread }: { unread: boolean }) {
  return (
    <View style={styles.buttons}>
      <HeaderIcon icon="horn" label={t.titles.notices} dot={unread} onPress={() => router.push('/notices')} />
      <HeaderIcon icon="gear" label={t.common.settings} onPress={() => router.push('/settings')} />
    </View>
  );
}

function HeaderIcon({ icon, label, dot = false, onPress }: { icon: keyof typeof DOODLES; label: string; dot?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={4} onPress={onPress} style={({ pressed }) => [styles.icon, pressed && { opacity: 0.6 }]}>
      <Doodle name={icon} size={28} />
      {dot ? <View style={styles.dot} /> : null}
    </Pressable>
  );
}

function Friendship({ person, reload }: { person: Page; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const { user_id: id, nickname, relation } = person;
  const act = (work: (id: string) => Promise<unknown>) => () =>
    run(async () => {
      await work(id);
      await reload();
    });
  if (relation === 'FRIENDS') {
    return <Button label={t.people.draw(nickname)} onPress={() => router.push({ pathname: '/people/[id]/draw', params: { id, name: nickname } })} />;
  }
  if (relation === 'BLOCKED') {
    return (
      <Card>
        <Note>{t.safety.blocked}</Note>
        <Note>{t.safety.unblockNote}</Note>
        <Problem error={error} />
        <Button label={t.safety.unblock} kind="plain" disabled={busy} onPress={act(api.unblock)} />
      </Card>
    );
  }
  return (
    <Card>
      <Note>{relation === 'RECEIVED' ? t.people.wants(nickname) : t.people.onlyFriends}</Note>
      <Problem error={error} />
      {relation === 'SENT' ? (
        <Button label={t.people.cancel} kind="plain" disabled={busy} onPress={act(api.unfriend)} />
      ) : (
        <Button label={relation === 'RECEIVED' ? t.people.accept : t.people.request} disabled={busy} onPress={act(api.befriend)} />
      )}
      {relation === 'RECEIVED' ? <TextButton label={t.people.decline} disabled={busy} onPress={act(api.unfriend)} /> : null}
    </Card>
  );
}

function Unfriend({ person, reload }: { person: Page; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Problem error={error} />
      <TextButton
        label={t.people.unfriend}
        disabled={busy}
        onPress={() =>
          Alert.alert(t.people.askUnfriend(person.nickname), t.people.unfriendMeans, [
            { text: t.common.cancel, style: 'cancel' },
            {
              text: t.people.unfriend,
              style: 'destructive',
              onPress: () =>
                run(async () => {
                  await api.unfriend(person.user_id);
                  await reload();
                }),
            },
          ])
        }
      />
    </>
  );
}

/** 신고와 차단. */
function Safety({ person, reload }: { person: Page; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const block = () =>
    askBlock(person.nickname, () =>
      run(async () => {
        await api.block(person.user_id);
        await reload();
      }),
    );
  return (
    <>
      <Problem error={error} />
      {person.relation === 'BLOCKED' ? null : <TextButton label={t.safety.block} disabled={busy} onPress={block} />}
      <TextButton label={t.safety.report} onPress={() => openReport('PERSON', person.user_id, person.relation === 'BLOCKED' ? undefined : person)} />
    </>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 4 },
  words: { flex: 1, gap: 4 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 },
  count: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 20, color: INK },
  link: { textDecorationLine: 'underline' },
  buttons: { flexDirection: 'row', gap: 6, paddingRight: 12 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 4, right: 3, width: 9, height: 9, borderRadius: 5, backgroundColor: RED },
});
