import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { DrawingCanvas } from './DrawingCanvas';
import type { Stroke } from './strokes';

const COLORS = [
  ['검정', '#2B2118'],
  ['빨강', '#E4572E'],
  ['노랑', '#F3A712'],
  ['초록', '#4CAF50'],
  ['파랑', '#2E86DE'],
  ['지우개', '#FFFFFF'],
];
const WIDTHS: [string, number][] = [
  ['얇게', 10],
  ['보통', 28],
  ['굵게', 64],
];

interface Props {
  strokes: Stroke[];
  /** 빠르게 이어 그려도 선이 빠지지 않도록 바꾸는 함수를 넘긴다. */
  onChange: (update: (strokes: Stroke[]) => Stroke[]) => void;
}

export function DrawingPad({ strokes, onChange }: Props) {
  const size = useWindowDimensions().width - 32;
  const [color, setColor] = useState(COLORS[0][1]);
  const [width, setWidth] = useState(WIDTHS[1][1]);
  const chip = (label: string, onPress: () => void, on = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={[styles.chip, on && styles.chipOn]}
    >
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
  return (
    <>
      <DrawingCanvas
        size={size}
        color={color}
        width={width}
        strokes={strokes}
        onStroke={(points) => onChange((all) => [...all, { color, width, points }])}
      />
      <View style={styles.row}>
        {COLORS.map(([name, value]) => (
          <Pressable
            key={value}
            accessibilityLabel={name}
            accessibilityRole="button"
            accessibilityState={{ selected: value === color }}
            onPress={() => setColor(value)}
            style={[styles.color, { backgroundColor: value }, value === color && styles.colorOn]}
          />
        ))}
      </View>
      <View style={styles.row}>
        {WIDTHS.map(([label, value]) => chip(label, () => setWidth(value), value === width))}
        {chip('되돌리기', () => onChange((all) => all.slice(0, -1)))}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  color: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: '#E8D9B5' },
  colorOn: { borderColor: '#2B2118', borderWidth: 4 },
  chip: { paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', borderRadius: 22, backgroundColor: 'white' },
  chipOn: { backgroundColor: '#2B2118' },
  chipText: { color: '#2B2118', fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: 'white' },
});
