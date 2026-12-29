import { useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Crayon, Doodle } from '@/components/sketch';
import { SocialButtons } from '@/components/SocialButtons';
import { Button, Field, Note, Problem, Screen, useAction } from '@/components/ui';
import { t } from '@/i18n';
import { AiNotice, LegalLinks } from '@/components/Agreements';
import { canUseTestLogin, loginForTest, loginWithApple, loginWithBrowser, notice } from '@/lib/login';
import { APP_NAME, CRAYON, HAND, INK, LOGO, SOFT } from '@/theme';

export default function Login() {
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  // 작은 화면에서도 약관 안내까지 넘기지 않고 보이게 로고를 올린다.
  const { height } = useWindowDimensions();
  const short = height < 740;
  // 남는 높이만큼 로그인 버튼을 로고에서 멀리, 엄지가 닿는 아래쪽에 둔다.
  const drop = Math.max(0, height - 720);
  const enter = (login: () => Promise<void>) =>
    run(() => {
      notice.seen = true;
      return login();
    });
  return (
    <Screen>
      <View style={[styles.hero, short && styles.short]}>
        <Doodle name="cloud" fill={CRAYON.blue} size={64} style={{ position: 'absolute', top: 70, left: 18 }} />
        <Doodle name="star" fill={CRAYON.yellow} size={44} style={{ position: 'absolute', top: 96, right: 34 }} />
        <Doodle name="heart" fill={CRAYON.pink} size={34} style={{ position: 'absolute', top: 214, left: 36 }} />
        <Doodle name="pencil" fill={CRAYON.green} size={56} style={{ position: 'absolute', top: 226, right: 42 }} />
        <Text style={styles.logo}>{APP_NAME}</Text>
        <Crayon width={210} color={CRAYON.yellow} />
        <Text style={styles.tagline}>{t.login.tagline}</Text>
      </View>
      <Problem error={error} />
      <Text style={[styles.start, { marginTop: drop }]}>{t.login.start}</Text>
      <SocialButtons
        disabled={busy}
        onPress={(provider) => enter(() => (provider === 'apple' ? loginWithApple() : loginWithBrowser(provider)))}
      />
      <View style={styles.legal}>
        <AiNotice small />
        <LegalLinks small />
      </View>
      {canUseTestLogin ? (
        <View style={styles.test}>
          <Note>개발용 로그인 (영문 이름, 로컬 서버에서만 보여요)</Note>
          <Field value={name} onChangeText={setName} placeholder="mina" autoCapitalize="none" autoCorrect={false} />
          <Button
            label="테스트 계정으로 시작"
            kind="plain"
            disabled={busy || !/^[a-z0-9]+$/.test(name)}
            onPress={() => enter(() => loginForTest(name))}
          />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: 110, paddingBottom: 28 },
  short: { marginTop: -64, paddingBottom: 14 },
  logo: { fontFamily: LOGO, letterSpacing: -4.8, fontSize: 108, lineHeight: 140, color: INK },
  tagline: { fontFamily: HAND, letterSpacing: -1.0, fontSize: 22, color: INK, marginTop: 10, textAlign: 'center' },
  legal: { alignItems: 'center', marginTop: 14, gap: 4, paddingHorizontal: 28 },
  start: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 18, color: SOFT, textAlign: 'center' },
  test: { marginTop: 32, gap: 10 },
});
