import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SketchBox } from '@/components/sketch';
import { Note, Screen } from '@/components/ui';
import { t } from '@/i18n';
import { useAge } from '@/lib/age';
import { openLicenses, openPrivacy, openTerms } from '@/lib/legal';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { DOT, HAND, INK, RED, SOFT } from '@/theme';
import { forgetDevice, pushAllowed } from '@/push';

/** 설정. 계정 관리, 앱 설정, 정보를 묶음으로 보여 준다. */
export default function Settings() {
  const { profile } = useSession();
  const { born } = useAge();
  const allowed = usePushAllowed();
  const phone = () => Linking.openSettings();
  const logOut = () =>
    Alert.alert(t.home.askLogOut, undefined, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.logOut,
        style: 'destructive',
        onPress: async () => {
          await forgetDevice();
          await supabase.auth.signOut({ scope: 'local' });
        },
      },
    ]);
  return (
    <Screen>
      <Section title={t.app.account}>
        <Item label={t.app.edit} value={profile?.nickname} onPress={() => router.push('/settings/profile')} />
        <Item label={t.titles.friends} onPress={() => router.push('/friends')} />
        <Item label={t.safety.list} onPress={() => router.push('/settings/blocks')} />
      </Section>
      <Section title={t.app.phone}>
        <Item label={t.app.notifications} value={allowed ? t.app.on : t.app.off} onPress={phone} />
        <Item label={t.app.language} value={t.app.languageName} onPress={phone} />
        <Item label={t.age.title} value={born ? t.age.born(born.year, born.month) : t.age.unset} onPress={() => router.push('/settings/age')} />
      </Section>
      <Section title={t.app.info}>
        <Item label={t.titles.notices} onPress={() => router.push('/notices')} />
        <Item label={t.join.terms} onPress={openTerms} />
        <Item label={t.join.privacy} onPress={openPrivacy} />
        <Item label={t.app.licenses} onPress={openLicenses} />
        <Item label={t.app.version} value={Constants.expoConfig?.version} />
      </Section>
      <Section>
        <Item label={t.common.logOut} onPress={logOut} />
        <Item label={t.titles.deleteAccount} danger onPress={() => router.push('/settings/delete')} />
      </Section>
    </Screen>
  );
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      {title ? <Note>{title}</Note> : null}
      <SketchBox style={styles.box}>{children}</SketchBox>
    </View>
  );
}

/** 한 줄. 누를 수 없으면 값만 보여 준다. */
function Item({ label, value, danger = false, onPress }: { label: string; value?: string; danger?: boolean; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.item, pressed && { opacity: 0.5 }]}>
      <Text style={[styles.label, danger && { color: RED }]}>{label}</Text>
      {value ? (
        <Text numberOfLines={1} style={styles.value}>
          {value}
        </Text>
      ) : null}
      {onPress ? <Text style={styles.value}>›</Text> : null}
    </Pressable>
  );
}

/** 휴대폰에서 알림을 허용했는지. 설정에서 바꾸고 돌아오면 다시 본다. */
function usePushAllowed() {
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    const check = () => pushAllowed().then(setAllowed);
    check();
    const subscription = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => subscription.remove();
  }, []);
  return allowed;
}

const styles = StyleSheet.create({
  section: { gap: 6 },
  box: { paddingHorizontal: 16, paddingVertical: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderBottomWidth: 1, borderBottomColor: DOT },
  label: { flex: 1, fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  value: { maxWidth: '55%', fontFamily: HAND, letterSpacing: -0.8, fontSize: 19, color: SOFT },
});
