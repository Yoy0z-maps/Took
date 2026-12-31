import { router } from 'expo-router';
import { type PropsWithChildren, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useRotationGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import { EditableDecorations } from '@/components/Decorations';
import { GifPicker } from '@/components/GifPicker';
import { SketchBox, SketchPage } from '@/components/sketch';
import { Field, Note } from '@/components/ui';
import { t } from '@/i18n';
import { useAge } from '@/lib/age';
import { type Decoration, type Draft, fit, MAX_DECORATIONS, MAX_GIFS, type Move, moved } from '@/lib/decorations';
import { hasGifs } from '@/lib/klipy';
import { CRAYON, HAND, INK } from '@/theme';

const COLORS = ['#2B211A', '#FFFFFF', '#E4572E', '#F58F29', '#FFD36B', '#4CAF50', '#2E86DE', '#1B3A6B', '#8E5BD0', '#F06CA8', '#8A5A3C', '#8C8C8C'];
const EMOJI = [
  ...['😂', '🤣', '😍', '🥰', '😎', '🤔', '😴', '😭', '😱', '🥳', '😡', '🙄', '🤯', '🫠', '👀', '👍'],
  ...['👏', '🙏', '💪', '❤️', '💔', '💯', '🔥', '✨', '🎉', '🎨', '✏️', '⭐', '🌈', '☀️', '🌙', '⚡'],
  ...['🌸', '🍀', '🐶', '🐱', '🐰', '🐻', '🐸', '🦄', '👻', '💩', '🍕', '🍰', '☕', '⚽', '🎵', '👑'],
];
const RADIANS = Math.PI / 180;
/** 작은 것도 잡히도록 손가락 둘레로 넉넉히 본다. */
const REACH = 14;

/** 스토리 화면의 그림 한 변. 화면의 여백과 종이 테두리를 뺀다. */
export const usePageSize = () => useWindowDimensions().width - 36 - 12;

/** 저장된 꾸미기를 고칠 수 있게 연다. */
export const toDrafts = (items: Decoration[] | undefined): Draft[] => (items ?? []).map((item, key) => ({ ...item, key }));

interface Props extends PropsWithChildren {
  items: Draft[];
  onChange: (update: (items: Draft[]) => Draft[]) => void;
  locked?: boolean;
}

/** 그림(children) 위에 글자, 이모지, GIF를 붙이고 손가락으로 옮기고 키우고 돌린다. */
export function Decorator({ children, items, onChange, locked = false }: Props) {
  const size = usePageSize();
  const { gifs, ads } = useAge();
  const [selected, setSelected] = useState<number | null>(null);
  const [open, setOpen] = useState<'emoji' | 'gif' | null>(null);
  const boxes = useRef(new Map<number, { width: number; height: number }>());
  /** 지금 손가락이 끄는 것. 빈 곳을 짚었으면 null이다. */
  const held = useRef<number | null>(null);
  const pinched = useRef(false);
  const current = items.find((d) => d.key === selected);

  const change = (key: number | null, update: (item: Draft) => Draft) => onChange((all) => all.map((d) => (d.key === key ? update(d) : d)));
  const move = (key: number | null, by: Move) => key !== null && change(key, (d) => moved(d, by));

  const add = (item: Decoration) => {
    const key = Math.max(-1, ...items.map((d) => d.key)) + 1;
    onChange((all) => [...all, { ...item, key }]);
    setSelected(key);
    setOpen(null);
  };
  // 같은 자리에 겹치지 않게 조금씩 비켜 놓는다.
  const place = (size: number) => ({ x: 0.5, y: 0.3 + (items.length % 5) * 0.1, size, angle: 0 });
  const full = items.length >= MAX_DECORATIONS;
  const gifsFull = items.filter((d) => d.kind === 'GIF').length >= MAX_GIFS;

  /** 짚은 곳의 맨 위에 있는 것. 돌아가 있으면 짚은 점을 거꾸로 돌려 본다. */
  const hit = (x: number, y: number) =>
    items.findLast((d) => {
      const box = boxes.current.get(d.key);
      if (!box) return false;
      const [dx, dy] = [x - d.x * size, y - d.y * size];
      const [sin, cos] = [Math.sin(-d.angle * RADIANS), Math.cos(-d.angle * RADIANS)];
      return Math.abs(dx * cos - dy * sin) < box.width / 2 + REACH && Math.abs(dx * sin + dy * cos) < box.height / 2 + REACH;
    })?.key ?? null;

  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    onBegin: ({ x, y }) => {
      pinched.current = false;
      const key = locked ? null : hit(x, y);
      held.current = key;
      if (key === null) return;
      setSelected(key);
      // 다른 것에 가린 것도 보이도록 잡은 것을 맨 위로 올린다.
      onChange((all) => (all.at(-1)?.key === key ? all : [...all.filter((d) => d.key !== key), ...all.filter((d) => d.key === key)]));
    },
    onUpdate: ({ changeX, changeY }) => move(held.current, { dx: changeX / size, dy: changeY / size }),
    onFinalize: () => {
      // 빈 곳을 누르면 고른 것을 놓는다. 고른 것 밖에서 벌려 키우는 중이었으면 그대로 둔다.
      if (held.current === null && !pinched.current && !locked) setSelected(null);
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onActivate: () => {
      pinched.current = true;
    },
    onUpdate: ({ scaleChange }) => !locked && move(selected, { scale: scaleChange }),
  });
  const rotation = useRotationGesture({
    runOnJS: true,
    onActivate: () => {
      pinched.current = true;
    },
    onUpdate: ({ rotationChange }) => !locked && move(selected, { turn: rotationChange / RADIANS }),
  });
  const gesture = useSimultaneousGestures(pan, pinch, rotation);

  const chip = (label: string, onPress: () => void, { on = false, off = false } = {}) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled: off || locked }}
      disabled={off || locked}
      onPress={onPress}
      style={(off || locked) && { opacity: 0.4 }}
    >
      <SketchBox fill={on ? CRAYON.yellow : 'white'} lineWidth={1.5} radius={16} style={styles.chip}>
        <Text style={styles.chipText}>{label}</Text>
      </SketchBox>
    </Pressable>
  );

  return (
    <>
      <SketchPage>
        <GestureDetector gesture={gesture}>
          <View collapsable={false}>
            {children}
            <EditableDecorations
              items={items}
              size={size}
              selected={selected}
              onSize={(key, width, height) => boxes.current.set(key, { width, height })}
            />
          </View>
        </GestureDetector>
      </SketchPage>
      <View style={styles.row}>
        {chip(t.decorate.addText, () => add({ kind: 'TEXT', ...place(0.11), text: '', color: COLORS[2], fill: false }), { off: full })}
        {chip(t.decorate.addEmoji, () => setOpen(open === 'emoji' ? null : 'emoji'), { on: open === 'emoji', off: full })}
        {hasGifs && gifs !== 'blocked' ? chip(t.decorate.addGif, () => (gifs === 'ok' ? setOpen('gif') : router.push('/settings/age')), { off: full || gifsFull }) : null}
      </View>
      {open === 'emoji' && !full ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.scroll}>
          <View style={styles.emoji}>
            {EMOJI.map((emoji) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={emoji}
                onPress={() => add({ kind: 'TEXT', ...place(0.2), text: emoji, color: COLORS[0], fill: false })}
                style={({ pressed }) => [styles.emojiButton, pressed && { opacity: 0.5 }]}
              >
                <Text allowFontScaling={false} style={{ fontSize: 30 }}>
                  {emoji}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      ) : null}
      {current ? (
        <>
          {current.kind === 'TEXT' ? (
            <>
              <Field
                key={current.key}
                accessibilityLabel={t.decorate.text}
                autoFocus={!current.text}
                multiline
                editable={!locked}
                placeholder={t.decorate.placeholder}
                value={current.text}
                onChangeText={(text) => change(current.key, (d) => (d.kind === 'TEXT' ? { ...d, text: fit(text) } : d))}
              />
              <View style={styles.row}>
                {COLORS.map((color, i) => (
                  <Pressable
                    key={color}
                    accessibilityRole="button"
                    accessibilityLabel={t.decorate.colors[i]}
                    accessibilityState={{ selected: color === current.color }}
                    disabled={locked}
                    onPress={() => change(current.key, (d) => (d.kind === 'TEXT' ? { ...d, color } : d))}
                  >
                    <SketchBox
                      fill={color}
                      lineWidth={color === current.color ? 3.4 : 1.4}
                      radius={21}
                      style={[styles.color, color === current.color && styles.colorOn]}
                    />
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          <View style={styles.row}>
            {current.kind === 'TEXT'
              ? chip(t.decorate.fill, () => change(current.key, (d) => (d.kind === 'TEXT' ? { ...d, fill: !d.fill } : d)), { on: current.fill })
              : null}
            {chip(t.decorate.bigger, () => move(current.key, { scale: 1.2 }))}
            {chip(t.decorate.smaller, () => move(current.key, { scale: 1 / 1.2 }))}
            {chip(t.decorate.turn, () => move(current.key, { turn: 15 }))}
            {chip(t.decorate.remove, () => {
              onChange((all) => all.filter((d) => d.key !== current.key));
              setSelected(null);
            })}
          </View>
        </>
      ) : (
        <Note>{t.decorate.how}</Note>
      )}
      {open === 'gif' && gifs === 'ok' ? (
        <GifPicker ads={ads} onClose={() => setOpen(null)} onPick={({ id, url, ratio }) => add({ kind: 'GIF', ...place(0.45), id, url, ratio })} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  chip: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  chipText: { fontFamily: HAND, letterSpacing: -0.9, color: INK, fontSize: 19 },
  color: { width: 42, height: 42 },
  colorOn: { transform: [{ translateY: -4 }] },
  scroll: { marginHorizontal: -18, flexGrow: 0 },
  // 세 줄로 놓고 옆으로 민다.
  emoji: { height: 144, flexWrap: 'wrap', paddingHorizontal: 18 },
  emojiButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
