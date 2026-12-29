import { useTypeface } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import { useLocalSearchParams } from 'expo-router';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check } from '@/components/Agreements';
import { SketchBox } from '@/components/sketch';
import { Button, Card, Loading, Note, Problem, Screen, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { makePen, RATIOS, renderCard, type CardSpec, type Ratio } from '@/share/card';
import { specOf, templatesOf, type Shown, type Template } from '@/share/templates';
import { useLoad } from '@/lib/useLoad';
import { CRAYON, HAND, HANDS, INK } from '@/theme';

const SIZES: [Ratio, string][] = [
  ['9:16', t.share.story],
  ['4:5', t.share.feed],
  ['1:1', t.share.square],
];

/** 미리 보기로 만든 파일을 그대로 저장하고 공유한다. */
export default function ShareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useCallback(async () => {
    const game = await api.game(id);
    const group = await api.group(game.group_id);
    return { templates: templatesOf(game), game, group };
  }, [id]);
  const { data, error, reload } = useLoad(load);
  // 친구의 이름은 다른 언어일 수 있어, 내 언어의 글꼴에 없는 글자는 다른 글꼴에서 찾는다.
  const [ko, ja, hans, hant] = [
    useTypeface(HANDS.Gaegu_700Bold),
    useTypeface(HANDS.YuseiMagic_400Regular),
    useTypeface(HANDS.ZCOOLKuaiLe_400Regular),
    useTypeface(HANDS.LXGWWenKaiTC_700Bold),
  ];
  const pens = useMemo(() => {
    if (!ko || !ja || !hans || !hant) return null;
    const faces = { Gaegu_700Bold: ko, YuseiMagic_400Regular: ja, ZCOOLKuaiLe_400Regular: hans, LXGWWenKaiTC_700Bold: hant };
    return { text: makePen([faces[HAND], ko, ja, hans, hant]), logo: makePen([ko]) };
  }, [ko, ja, hans, hant]);
  const [key, setKey] = useState<string | null>(null);
  const [ratio, setRatio] = useState<Ratio>('9:16');
  const [shown, setShown] = useState<Shown>({ name: false, group: false, date: false });
  const [make, setMake] = useState<{ key: string; spec: (shown: Shown) => CardSpec } | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [saved, setSaved] = useState(false);
  const action = useAction();

  const template = data?.templates.find((t) => t.key === key) ?? data?.templates[0];
  const chosen = template?.key;

  const prepare = useCallback(() => {
    if (!data || !template) return;
    setFailed(null);
    specOf(data.game, template, data.group.name).then((spec) => setMake({ key: template.key, spec }), setFailed);
    // 20초마다 새로 불러와도 고른 카드가 같으면 다시 만들지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, data?.game.result?.ai?.state]);
  useEffect(prepare, [prepare]);

  useEffect(() => {
    if (!make || make.key !== chosen || !pens) return;
    try {
      const next = new File(Paths.cache, `took-${Date.now()}.png`);
      next.write(renderCard(make.spec(shown), ratio, pens.text, pens.logo));
      setFile(next);
      setSaved(false);
      return () => {
        if (next.exists) next.delete();
      };
    } catch (e) {
      setFailed(e as Error);
    }
  }, [make, chosen, pens, shown, ratio]);

  if (!data) {
    return error ? (
      <Screen>
        <Problem error={error} onRetry={reload} />
      </Screen>
    ) : (
      <Loading />
    );
  }
  if (!template) {
    return (
      <Screen>
        <Note>{t.share.nothing}</Note>
      </Screen>
    );
  }
  const record = (t: Template) => api.sendGameFeedback(id, 'SHARE', t.kind).catch(() => {});
  const share = () =>
    action.run(async () => {
      await Sharing.shareAsync(file!.uri, { mimeType: 'image/png', UTI: 'public.png' });
      record(template);
    });
  const save = () =>
    action.run(async () => {
      // Android 10부터는 권한 없이 저장할 수 있다.
      if (Platform.OS === 'ios' || Number(Platform.Version) < 29) {
        const { granted } = await MediaLibrary.requestPermissionsAsync(true);
        if (!granted) throw new Error(t.share.allowPhotos);
      }
      await MediaLibrary.Asset.create(file!.uri);
      setSaved(true);
      record(template);
    });
  const toggle = (what: keyof Shown) => setShown((s) => ({ ...s, [what]: !s[what] }));
  const [w, h] = RATIOS[ratio];
  return (
    <Screen>
      {data.templates.length > 1 ? (
        <View style={styles.row}>
          {data.templates.map((t) => (
            <Chip key={t.key} label={t.label} on={t.key === chosen} onPress={() => setKey(t.key)} />
          ))}
        </View>
      ) : null}
      <View style={styles.row}>
        {SIZES.map(([value, label]) => (
          <Chip key={value} label={label} on={value === ratio} onPress={() => setRatio(value)} />
        ))}
      </View>
      <View style={[styles.preview, { aspectRatio: w / h, width: ratio === '9:16' ? '72%' : '100%' }]}>
        {file ? <Image accessibilityLabel={t.share.preview} source={{ uri: file.uri }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : <Loading />}
      </View>
      <Problem error={failed} onRetry={prepare} />
      <Card>
        {template.kind === 'REVEAL' ? null : (
          <Check on={shown.name} label={template.kind === 'FINAL' ? t.share.names : t.share.name} onPress={() => toggle('name')} />
        )}
        <Check on={shown.group} label={t.share.group} onPress={() => toggle('group')} />
        <Check on={shown.date} label={t.share.date} onPress={() => toggle('date')} />
      </Card>
      <Problem error={action.error} />
      <Button label={t.share.share} disabled={!file || action.busy} onPress={share} />
      <Button label={saved ? t.share.saved : t.share.save} kind="plain" disabled={!file || action.busy || saved} onPress={save} />
      {template.kind === 'MINE' || template.kind === 'REVEAL' ? null : <Note>{t.share.askFriend}</Note>}
    </Screen>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}>
      <SketchBox fill={on ? CRAYON.yellow : 'white'} lineWidth={1.5} radius={16} style={styles.chip}>
        <Text style={styles.chipText}>{label}</Text>
      </SketchBox>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  chipText: { fontFamily: HAND, letterSpacing: -0.9, fontSize: 19, color: INK },
  preview: { alignSelf: 'center', borderRadius: 16, overflow: 'hidden' },
});
