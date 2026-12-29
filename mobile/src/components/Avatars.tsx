import { StyleSheet, Text, View } from 'react-native';
import { SketchBox } from '@/components/sketch';
import { crayonAt, HAND, INK, SOFT } from '@/theme';

/** 친구들을 이름 첫 글자가 적힌 동그라미로 보여 준다. */
export function Avatars({ names }: { names: string[] }) {
  return (
    <View style={styles.row} accessible accessibilityLabel={names.join(', ')}>
      {names.map((name, i) => (
        <View key={i} style={styles.person}>
          <SketchBox fill={crayonAt(i)} lineWidth={1.5} radius={21} style={styles.circle}>
            <Text style={styles.letter}>{[...name][0]}</Text>
          </SketchBox>
          <Text numberOfLines={1} style={styles.name}>
            {name}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  person: { alignItems: 'center', gap: 2, maxWidth: 64 },
  circle: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  name: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 16, color: SOFT },
});
