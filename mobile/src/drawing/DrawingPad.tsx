import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SketchBox, SketchPage } from '@/components/sketch';
import { t } from '@/i18n';
import { CRAYON, HAND, INK } from '@/theme';
import { DrawingCanvas } from './DrawingCanvas';
import type { Stroke } from './strokes';

const ERASER = '#FFFFFF';
const COLORS = [
  [t.pad.black, '#2B2118'],
  [t.pad.red, '#E4572E'],
  [t.pad.yellow, '#F3A712'],
  [t.pad.green, '#4CAF50'],
  [t.pad.blue, '#2E86DE'],
  [t.pad.eraser, ERASER],
];
const WIDTHS: [string, number][] = [
  [t.pad.thin, 10],
  [t.pad.medium, 28],
  [t.pad.thick, 64],
];

/** 종이 테두리와 그림판 사이의 틈. */
const FRAME = 6;

interface Props {
  strokes: Stroke[];
  /** 빠르게 이어 그려도 선이 빠지지 않도록 바꾸는 함수를 넘긴다. */
  onChange: (update: (strokes: Stroke[]) => Stroke[]) => void;
  /** 고칠 수 없는 앞 사람의 선. */
  base?: Stroke[];
  /** 색만 고른다. 지우개, 굵기, 되돌리기가 없다. */
  simple?: boolean;
  locked?: boolean;
}

export function DrawingPad({ strokes, onChange, base, simple = false, locked = false }: Props) {
  const size = useWindowDimensions().width - 36 - FRAME * 2;
  const [color, setColor] = useState(COLORS[0][1]);
  const [width, setWidth] = useState(WIDTHS[1][1]);
  const chip = (label: string, onPress: () => void, on = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
    >
      <SketchBox fill={on ? CRAYON.yellow : 'white'} lineWidth={1.5} radius={16} style={styles.chip}>
        <Text style={styles.chipText}>{label}</Text>
      </SketchBox>
    </Pressable>
  );
  return (
    <>
      <SketchPage>
        <DrawingCanvas
          size={size}
          color={color}
          width={width}
          strokes={base ? [...base, ...strokes] : strokes}
          locked={locked}
          onStroke={(points) => onChange((all) => [...all, { color, width, points }])}
        />
      </SketchPage>
      <View style={styles.row}>
        {(simple ? COLORS.slice(0, -1) : COLORS).map(([name, value]) => (
          <Pressable
            key={value}
            accessibilityLabel={name}
            accessibilityRole="button"
            accessibilityState={{ selected: value === color }}
            onPress={() => setColor(value)}
          >
            <SketchBox
              fill={value}
              lineWidth={value === color ? 3.4 : 1.4}
              radius={23}
              style={[styles.color, value === color && styles.colorOn]}
            >
              {value === ERASER ? <Text numberOfLines={1} adjustsFontSizeToFit style={styles.eraser}>{t.pad.eraser}</Text> : null}
            </SketchBox>
          </Pressable>
        ))}
      </View>
      {simple ? null : (
        <View style={styles.row}>
          {WIDTHS.map(([label, value]) => chip(label, () => setWidth(value), value === width))}
          {chip(t.pad.undo, () => onChange((all) => all.slice(0, -1)))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  color: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  colorOn: { transform: [{ translateY: -4 }] },
  eraser: { paddingHorizontal: 4, fontFamily: HAND, letterSpacing: -0.6, fontSize: 13, color: INK },
  chip: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  chipText: { fontFamily: HAND, letterSpacing: -0.9, color: INK, fontSize: 19 },
});
