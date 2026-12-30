import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SketchBox } from '@/components/sketch';
import { Card } from '@/components/ui';
import { t } from '@/i18n';
import { openPrivacy, openTerms } from '@/lib/legal';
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

const Link = ({ label, onPress, small }: { label: string; onPress: () => void; small: boolean }) => (
  <Pressable accessibilityRole="link" hitSlop={10} onPress={onPress}>
    <Text style={[styles.link, small && styles.small]}>{label}</Text>
  </Pressable>
);

export interface Agreed {
  adult: boolean;
  terms: boolean;
}
export const NOTHING_AGREED: Agreed = { adult: false, terms: false };
export const canJoin = (agreed: Agreed) => agreed.adult && agreed.terms;

export const LegalLinks = ({ small = false }: { small?: boolean }) => (
  <View style={styles.links}>
    <Link label={t.join.terms} onPress={openTerms} small={small} />
    <Link label={t.join.privacy} onPress={openPrivacy} small={small} />
  </View>
);

/** 가입할 때 받는 동의. */
export function Agreements({ value, onChange }: { value: Agreed; onChange: (value: Agreed) => void }) {
  const toggle = (key: keyof Agreed) => onChange({ ...value, [key]: !value[key] });
  return (
    <Card>
      <Check on={value.adult} label={t.join.age} onPress={() => toggle('adult')} />
      <Check on={value.terms} label={t.join.termsCheck} onPress={() => toggle('terms')} />
      <LegalLinks />
    </Card>
  );
}

/**
 * 그림과 적은 답을 툭AI(OpenAI)로 보낸다고 알리는 문장. 로그인 화면에 있고, 이미 로그인한 사람은 약관 화면에서 본다.
 * 이 문장을 보고 계속한 사람만 서버에 ai를 켠다. 서버는 모두 켜진 판만 OpenAI로 보낸다.
 */
export const AiNotice = ({ small = false }: { small?: boolean }) => (
  <Text lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced" style={[styles.notice, small && styles.small]}>{t.join.aiNotice}</Text>
);
/** 이 안내를 보고 동의했다는 기록. 보내는 것이 늘어 문장이 바뀌면 서버의 FILTER_NOTICE_VERSION과 함께 올린다. */
export const AI_AGREED = { ai: true, ai_notice: 3 } as const;

const styles = StyleSheet.create({
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  box: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 8, paddingVertical: 4 },
  link: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 17, color: SOFT, textDecorationLine: 'underline' },
  notice: { fontFamily: HAND, letterSpacing: -0.7, fontSize: 18, lineHeight: 26, color: INK, textAlign: 'center' },
  small: { letterSpacing: -0.5, fontSize: 14, lineHeight: 20 },
});
