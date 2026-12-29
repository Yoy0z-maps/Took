import * as Apple from 'expo-apple-authentication';
import { useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Button, Field, INK, Note, Problem, Screen, useAction } from '@/components/ui';
import { canUseTestLogin, loginForTest, loginWithApple, loginWithBrowser } from '@/lib/login';

export default function Login() {
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  return (
    <Screen>
      <View style={styles.hero}>
        <Text style={styles.logo}>툭!</Text>
        <Text style={styles.tagline}>친구끼리 이어 그리는 릴레이</Text>
      </View>
      <Problem error={error} />
      <Button label="카카오로 시작하기" disabled={busy} onPress={() => run(() => loginWithBrowser('kakao'))} />
      <Button label="Google로 시작하기" disabled={busy} onPress={() => run(() => loginWithBrowser('google'))} />
      {Platform.OS === 'ios' ? (
        <Apple.AppleAuthenticationButton
          buttonType={Apple.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={Apple.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={25}
          style={styles.apple}
          onPress={() => run(loginWithApple)}
        />
      ) : null}
      {canUseTestLogin ? (
        <View style={styles.test}>
          <Note>개발용 로그인 (영문 이름, 로컬 서버에서만 보여요)</Note>
          <Field value={name} onChangeText={setName} placeholder="mina" autoCapitalize="none" autoCorrect={false} />
          <Button
            label="테스트 계정으로 시작"
            kind="plain"
            disabled={busy || !/^[a-z0-9]+$/.test(name)}
            onPress={() => run(() => loginForTest(name))}
          />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: 120, paddingBottom: 48, gap: 8 },
  logo: { fontSize: 72, fontWeight: '900', color: INK },
  tagline: { fontSize: 17, color: INK },
  apple: { height: 50 },
  test: { marginTop: 24, gap: 10 },
});
