import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AdView, AgentProbe, knownAgent } from '@/components/AdView';
import { SketchBox } from '@/components/sketch';
import { Body, Field, Note, Problem, TextButton } from '@/components/ui';
import { t } from '@/i18n';
import { type Ad, findGifs, type Found, type FoundGif, type GifKind } from '@/lib/klipy';
import { CRAYON, HAND, INK, PAPER } from '@/theme';

const COLUMNS = 3;
const GAP = 8;
/** 글자를 칠 때마다 찾지 않고 잠깐 멈추면 찾는다. */
const WAIT_MS = 500;

/** 세 개씩 한 줄로 놓는다. 광고는 한 줄을 다 쓰므로, 줄 중간에 오면 그 줄을 채운 다음에 놓는다. */
function toRows(found: Found[]) {
  const rows: (FoundGif[] | Ad)[] = [];
  let row: FoundGif[] = [];
  let ads: Ad[] = [];
  for (const item of found) {
    if ('ad' in item) ads.push(item);
    else row.push(item);
    if (row.length === COLUMNS || !row.length) {
      if (row.length) rows.push(row);
      rows.push(...ads);
      row = [];
      ads = [];
    }
  }
  return row.length ? [...rows, row, ...ads] : [...rows, ...ads];
}

/** KLIPY에서 GIF와 스티커를 찾는다. 아무것도 적지 않으면 인기 있는 것을 보여 준다. ads면 광고도 함께 보여 준다. */
export function GifPicker({ ads, onPick, onClose }: { ads: boolean; onPick: (gif: FoundGif) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width - 36;
  const cell = (width - GAP * (COLUMNS - 1)) / COLUMNS;
  const [kind, setKind] = useState<GifKind>('gifs');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ all: Found[]; more: boolean; page: number }>({ all: [], more: false, page: 0 });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const latest = useRef(0);
  // 광고를 달라고 하려면 웹뷰의 User-Agent부터 알아야 한다. 그 전에는 찾지 않는다.
  const [agent, setAgent] = useState(ads ? knownAgent() : '');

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
        const next = await findGifs(kind, query, page, agent ? { width, agent } : null);
        if (request !== latest.current) return;
        // 그 사이 순위가 바뀌면 다음 쪽에 같은 것이 또 올 수 있다.
        setFound((old) => {
          const before = page === 1 ? [] : old.all;
          const known = new Set(before.map((g) => g.id));
          return { all: [...before, ...next.found.filter((g) => !known.has(g.id))], more: next.more, page };
        });
      } catch (e) {
        if (request === latest.current) setError(e as Error);
      } finally {
        if (request === latest.current) setBusy(false);
      }
    },
    [kind, query, agent, width],
  );
  useEffect(() => {
    setFound({ all: [], more: false, page: 0 });
    if (agent !== null) load(1);
  }, [load, agent]);
  const rows = useMemo(() => toRows(found.all), [found.all]);

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        {agent === null ? <AgentProbe onAgent={setAgent} /> : null}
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
          data={rows}
          keyExtractor={(row) => ('ad' in row ? row.id : row[0].id)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ gap: GAP, paddingBottom: 12 }}
          onEndReached={() => found.more && !busy && !error && load(found.page + 1)}
          renderItem={({ item: row }) =>
            'ad' in row ? (
              <AdView ad={row} />
            ) : (
              <View style={styles.row}>
                {row.map((gif) => (
                  <Pressable key={gif.id} accessibilityRole="button" accessibilityLabel={gif.title || t.decorate.gif} onPress={() => onPick(gif)}>
                    <Image source={{ uri: gif.preview }} resizeMode="contain" style={[styles.gif, { width: cell, height: cell }]} />
                  </Pressable>
                ))}
              </View>
            )
          }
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
  row: { flexDirection: 'row', gap: GAP },
  gif: { borderRadius: 10, backgroundColor: 'white' },
});
