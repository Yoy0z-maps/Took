import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SketchBox } from '@/components/sketch';
import { fullUrl, type Profile } from '@/lib/api';
import { useSession } from '@/lib/session';
import { crayonAt, HAND, INK, SOFT } from '@/theme';

/** 프로필 사진, 없으면 이름 첫 글자가 적힌 동그라미. index로 색을 정해 옆 사람과 겹치지 않게 한다. */
export function Avatar({ person, index, size = 42, strong = false }: { person: Profile; index: number; size?: number; strong?: boolean }) {
  const { token } = useSession();
  return (
    <SketchBox
      fill={crayonAt(index)}
      lineWidth={strong ? 3 : 1.5}
      radius={size / 2}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      {person.avatar_id ? (
        <Image
          source={{ uri: fullUrl(`/api/v1/avatars/${person.avatar_id}`), headers: { Authorization: `Bearer ${token}` } }}
          style={{ width: size - 9, height: size - 9, borderRadius: size / 2 }}
        />
      ) : (
        <Text style={[styles.letter, { fontSize: size / 2 }]}>{[...person.nickname][0]}</Text>
      )}
    </SketchBox>
  );
}

/** 여러 사람을 한 줄로 보여 준다. */
export function Avatars({ people }: { people: Profile[] }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={people.map((p) => p.nickname).join(', ')}>
      {people.map((person, i) => (
        <View key={person.user_id} style={styles.column}>
          <Avatar person={person} index={i} />
          <Text numberOfLines={1} style={styles.small}>
            {person.nickname}
          </Text>
        </View>
      ))}
    </View>
  );
}

interface PersonRowProps {
  person: Profile;
  index: number;
  strong?: boolean;
  /** 사진과 이름을 누르면 할 일. */
  onPress?: () => void;
  children?: ReactNode;
}

/** 사람 한 명과 오른쪽에 붙는 상태나 버튼. */
export function PersonRow({ person, index, strong, onPress, children }: PersonRowProps) {
  return (
    <View style={styles.person}>
      <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.who, pressed && { opacity: 0.6 }]}>
        <Avatar person={person} index={index} size={36} strong={strong} />
        <Text style={styles.name} numberOfLines={1}>
          {person.nickname}
        </Text>
      </Pressable>
      {typeof children === 'string' ? <Text style={[styles.status, strong && { color: INK }]}>{children}</Text> : children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  column: { alignItems: 'center', gap: 2, maxWidth: 64 },
  letter: { fontFamily: HAND, color: INK },
  small: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 16, color: SOFT },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 42 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK, flex: 1 },
  status: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: SOFT },
});
