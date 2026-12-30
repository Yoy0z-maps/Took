import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/Avatars';
import { Decorations } from '@/components/Decorations';
import { Doodle, SketchBox } from '@/components/sketch';
import { Drawing, Note } from '@/components/ui';
import { t } from '@/i18n';
import type { PersonStories, Post } from '@/lib/social';
import { useSession } from '@/lib/session';
import { CRAYON, HAND, INK, SOFT } from '@/theme';

const SIZE = 66;

function Circle({ label, name, onPress, children }: { label: string; name: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]}>
      {children}
      <Text numberOfLines={1} style={styles.name}>
        {name}
      </Text>
    </Pressable>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row}>
    {children}
  </ScrollView>
);

/** 메인 맨 위의 스토리. 아직 안 본 것은 크레용 색 고리를 두른다. */
export function StoryTray({ people }: { people: PersonStories[] }) {
  const { profile } = useSession();
  return (
    <Row>
      <Circle label={t.stories.draw} name={t.stories.add} onPress={() => router.push('/stories/new')}>
        <SketchBox fill={CRAYON.yellow} radius={SIZE / 2} style={styles.circle}>
          <Doodle name="plus" size={34} />
        </SketchBox>
      </Circle>
      {people.map(({ user, seen }, i) => {
        const mine = user.user_id === profile?.user_id;
        return (
          <Circle
            key={user.user_id}
            label={mine ? t.stories.mine : t.stories.of(user.nickname)}
            name={mine ? t.stories.mineShort : user.nickname}
            onPress={() => router.push({ pathname: '/stories/[id]', params: { id: user.user_id } })}
          >
            <SketchBox fill={seen ? 'white' : CRAYON.pink} line={seen ? SOFT : INK} radius={SIZE / 2} style={styles.circle}>
              <Avatar person={user} index={i} size={SIZE - 12} />
            </SketchBox>
          </Circle>
        );
      })}
    </Row>
  );
}

/** 페이지에 남긴 스토리. 누른 것부터 차례로 본다. */
export function Highlights({ userId, posts }: { userId: string; posts: Post[] }) {
  if (!posts.length) return null;
  return (
    <>
      <Note>{t.stories.highlights}</Note>
      <Row>
        {posts.map((post) => (
          <Pressable
            key={post.id}
            accessibilityRole="button"
            accessibilityLabel={t.stories.highlights}
            onPress={() => router.push({ pathname: '/stories/[id]', params: { id: userId, highlight: post.id } })}
            style={({ pressed }) => pressed && { opacity: 0.6 }}
          >
            <SketchBox radius={SIZE / 2} style={styles.circle}>
              <View style={styles.cover}>
                <Drawing path={post.image_url} label={t.stories.highlights} />
                <Decorations items={post.decorations} size={SIZE - 10} />
              </View>
            </SketchBox>
          </Pressable>
        ))}
      </Row>
    </>
  );
}

const styles = StyleSheet.create({
  // 화면의 여백 밖까지 밀리게 한다.
  scroll: { marginHorizontal: -18, flexGrow: 0 },
  row: { paddingHorizontal: 18, gap: 12 },
  item: { width: SIZE + 10, alignItems: 'center', gap: 4 },
  circle: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  cover: { width: SIZE - 10, height: SIZE - 10, borderRadius: SIZE / 2, overflow: 'hidden' },
  name: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 15, color: INK },
});
