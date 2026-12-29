import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { SketchBox } from '@/components/sketch';
import { Card, Note, Problem, useAction } from '@/components/ui';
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
      <Check on={value.adult} label="[필수] 만 14세 이상이에요" onPress={() => toggle('adult')} />
      <Check on={value.terms} label="[필수] 이용약관에 동의해요" onPress={() => toggle('terms')} />
      <View style={styles.links}>
        <Link label="이용약관 보기" onPress={openTerms} />
        <Link label="개인정보처리방침 보기" onPress={openPrivacy} />
      </View>
      <View style={styles.line} />
      <Check on={value.ai} label="[선택] 툭AI에게 내 그림 보여 주기" onPress={() => toggle('ai')} />
      <AiNotice />
    </Card>
  );
}

const AiNotice = () => (
  <>
    <Note>
      툭AI가 그림을 고르고 점수를 주도록, 게임에서 낸 그림과 제시어를 미국의 OpenAI로 보내요. 게임이 끝날 때마다 암호화된 통신으로 전송하고,
      이름과 프로필은 보내지 않아요. OpenAI는 악용을 막기 위해 최대 30일 보관한 뒤 지워요.
    </Note>
    <Note>동의하지 않아도 모든 게임을 할 수 있어요. 대신 내가 그린 판에는 툭AI가 쉬어요. 프로필에서 언제든 바꿀 수 있어요.</Note>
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
        label="툭AI에게 내 그림 보여 주기"
        onPress={() => run(async () => setProfile(await api.saveConsent({ ai: !on })))}
      />
      <AiNotice />
      <Problem error={error} />
      <View style={styles.links}>
        <Link label="이용약관" onPress={openTerms} />
        <Link label="개인정보처리방침" onPress={openPrivacy} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  box: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, fontFamily: HAND, letterSpacing: -0.9, fontSize: 21, color: INK },
  links: { flexDirection: 'row', gap: 20, paddingVertical: 4 },
  link: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 17, color: SOFT, textDecorationLine: 'underline' },
  line: { height: 1, backgroundColor: '#EADFCB', marginVertical: 6 },
});
