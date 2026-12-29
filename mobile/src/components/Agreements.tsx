import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SketchBox } from '@/components/sketch';
import { Card, Note, Problem, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { openPrivacy, openTerms } from '@/lib/legal';
import { useSession } from '@/lib/session';
import { CRAYON, HAND, INK, SOFT } from '@/theme';

export function Check({ on, label, onPress, disabled = false }: { on: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.check, (pressed || disabled) && { opacity: 0.6 }]}
    >
      <SketchBox fill={on ? CRAYON.yellow : 'white'} lineWidth={1.6} radius={8} style={styles.box}>
        {on ? (
          <Svg width={20} height={20} viewBox="0 0 20 20">
            <Path d="M3 11 L8 16 L17 4" fill="none" stroke={INK} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </Svg>
        ) : null}
      </SketchBox>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const Link = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="link" hitSlop={10} onPress={onPress}>
    <Text style={styles.link}>{label}</Text>
  </Pressable>
);

export interface Agreed {
  adult: boolean;
  terms: boolean;
  ai: boolean;
}
export const NOTHING_AGREED: Agreed = { adult: false, terms: false, ai: false };
export const canJoin = (agreed: Agreed) => agreed.adult && agreed.terms;

/** 가입할 때 받는 동의. 툭AI는 선택이라 따로 고르고, 미리 켜 두지 않는다. */
export function Agreements({ value, onChange }: { value: Agreed; onChange: (value: Agreed) => void }) {
  const toggle = (key: keyof Agreed) => onChange({ ...value, [key]: !value[key] });
  return (
    <Card>
      <Check on={value.adult} label={t.join.age} onPress={() => toggle('adult')} />
      <Check on={value.terms} label={t.join.termsCheck} onPress={() => toggle('terms')} />
      <View style={styles.links}>
        <Link label={t.join.seeTerms} onPress={openTerms} />
        <Link label={t.join.seePrivacy} onPress={openPrivacy} />
      </View>
      <View style={styles.line} />
      <Check on={value.ai} label={t.join.aiCheck} onPress={() => toggle('ai')} />
      <AiNotice />
    </Card>
  );
}

const AiNotice = () => (
  <>
    <Note>{t.join.aiWhat}</Note>
    <Note>{t.join.aiOptional}</Note>
  </>
);

/** 프로필에서 언제든 켜고 끈다. */
export function AiConsentSwitch() {
  const { profile, setProfile } = useSession();
  const { busy, error, run } = useAction();
  const on = profile?.ai_consent === true;
  return (
    <Card>
      <Check
        on={on}
        disabled={busy}
        label={t.join.aiSwitch}
        onPress={() => run(async () => setProfile(await api.saveConsent({ ai: !on })))}
      />
      <AiNotice />
      <Problem error={error} />
      <View style={styles.links}>
        <Link label={t.join.terms} onPress={openTerms} />
        <Link label={t.join.privacy} onPress={openPrivacy} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  box: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8, paddingVertical: 4 },
  link: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 17, color: SOFT, textDecorationLine: 'underline' },
  line: { height: 1, backgroundColor: '#EADFCB', marginVertical: 6 },
});
