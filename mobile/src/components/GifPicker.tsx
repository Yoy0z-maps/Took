import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SketchBox } from '@/components/sketch';
import { Body, Field, Note, Problem, TextButton } from '@/components/ui';
import { t } from '@/i18n';
import { findGifs, type FoundGif, type GifKind } from '@/lib/klipy';
import { CRAYON, HAND, INK, PAPER } from '@/theme';

const COLUMNS = 3;
const GAP = 8;
/** 글자를 칠 때마다 찾지 않고 잠깐 멈추면 찾는다. */
const WAIT_MS = 500;

/** KLIPY에서 GIF와 스티커를 찾는다. 아무것도 적지 않으면 인기 있는 것을 보여 준다. */
export function GifPicker({ onPick, onClose }: { onPick: (gif: FoundGif) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const cell = (useWindowDimensions().width - 36 - GAP * (COLUMNS - 1)) / COLUMNS;
  const [kind, setKind] = useState<GifKind>('gifs');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ gifs: FoundGif[]; more: boolean; page: number }>({ gifs: [], more: false, page: 0 });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), WAIT_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const load = useCallback(
    async (page: number) => {
      const request = ++latest.current;
      setBusy(true);
      setError(null);
      try {
        const next = await findGifs(kind, query, page);
        if (request !== latest.current) return;
        // 그 사이 순위가 바뀌면 다음 쪽에 같은 것이 또 올 수 있다.
        setFound((old) => {
          const before = page === 1 ? [] : old.gifs;
          const known = new Set(before.map((g) => g.id));
          return { gifs: [...before, ...next.gifs.filter((g) => !known.has(g.id))], more: next.more, page };
        });
      } catch (e) {
        if (request === latest.current) setError(e as Error);
      } finally {
        if (request === latest.current) setBusy(false);
      }
    },
    [kind, query],
  );
  useEffect(() => {
    setFound({ gifs: [], more: false, page: 0 });
    load(1);
  }, [load]);

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <View style={styles.top}>
          {(['gifs', 'stickers'] as const).map((k) => (
            <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: k === kind }} onPress={() => setKind(k)}>
              <SketchBox fill={k === kind ? CRAYON.yellow : 'white'} lineWidth={1.5} radius={16} style={styles.chip}>
                <Text style={styles.chipText}>{k === 'gifs' ? 'GIF' : t.decorate.stickers}</Text>
              </SketchBox>
            </Pressable>
          ))}
          <View style={{ flex: 1 }} />
          <TextButton label={t.common.cancel} onPress={onClose} />
        </View>
        {/* KLIPY가 어느 언어에서나 이 문구를 쓰라고 한다. */}
        <Field accessibilityLabel={t.decorate.findGif} placeholder="Search KLIPY" autoCorrect={false} returnKeyType="search" value={text} onChangeText={setText} />
        <FlatList
          data={found.gifs}
          keyExtractor={(gif) => gif.id}
          numColumns={COLUMNS}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={{ gap: GAP, paddingBottom: 12 }}
          onEndReached={() => found.more && !busy && !error && load(found.page + 1)}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" accessibilityLabel={item.title || t.decorate.gif} onPress={() => onPick(item)}>
              <Image source={{ uri: item.preview }} resizeMode="contain" style={[styles.gif, { width: cell, height: cell }]} />
            </Pressable>
          )}
          ListEmptyComponent={busy || error ? undefined : <Body center>{t.decorate.noGifs}</Body>}
          ListFooterComponent={
            <>
              {busy ? <ActivityIndicator color={INK} style={{ padding: 16 }} /> : null}
              <Problem error={error} onRetry={() => load(found.page + 1)} />
            </>
          }
        />
        <View style={{ alignItems: 'center', paddingBottom: insets.bottom + 6 }}>
          <Note>Powered by KLIPY</Note>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: PAPER, paddingHorizontal: 18, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  chipText: { fontFamily: HAND, letterSpacing: -0.9, color: INK, fontSize: 19 },
  gif: { borderRadius: 10, backgroundColor: 'white' },
});
