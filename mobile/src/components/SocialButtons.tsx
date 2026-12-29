import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { language, t } from '@/i18n';
import { HAND, INK } from '@/theme';

export type Provider = 'kakao' | 'google' | 'apple';

const SIZE = 60;

/** 색과 모양은 각 회사의 로그인 버튼 규칙을 따른다. 규칙상 손그림으로 바꾸지 않는다. 좌표는 24×24. */
const LOGOS: Record<Provider, { name: string; back: string; border?: string; paths: [string, string][] }> = {
  kakao: {
    name: t.login.kakao,
    back: '#FEE500',
    paths: [['M12 3.5C6.75 3.5 2.5 6.86 2.5 11c0 2.68 1.78 5.03 4.45 6.35l-.9 3.32c-.08.3.26.53.51.36l3.97-2.63c.48.05.97.07 1.47.07 5.25 0 9.5-3.35 9.5-7.47S17.25 3.5 12 3.5Z', '#000000']],
  },
  google: {
    name: 'Google',
    back: '#FFFFFF',
    border: '#747775',
    paths: [
      ['M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z', '#4285F4'],
      ['M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z', '#34A853'],
      ['M5.84 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84Z', '#FBBC05'],
      ['M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A11 11 0 0 0 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z', '#EA4335'],
    ],
  },
  apple: {
    name: 'Apple',
    back: '#000000',
    paths: [['M17.05 12.54c-.03-2.76 2.25-4.08 2.35-4.15-1.28-1.87-3.27-2.13-3.98-2.16-1.7-.17-3.31 1-4.17 1-.86 0-2.19-.97-3.6-.95-1.85.03-3.56 1.08-4.51 2.73-1.92 3.34-.49 8.28 1.38 10.99.92 1.33 2.01 2.82 3.44 2.77 1.38-.06 1.9-.89 3.57-.89 1.66 0 2.14.89 3.6.86 1.48-.03 2.42-1.35 3.33-2.69 1.05-1.54 1.48-3.03 1.51-3.11-.03-.01-2.89-1.11-2.92-4.4ZM14.31 4.44c.76-.92 1.27-2.2 1.13-3.47-1.09.04-2.42.73-3.2 1.65-.7.81-1.32 2.11-1.15 3.36 1.22.09 2.46-.62 3.22-1.54Z', '#FFFFFF']],
  },
};

export function SocialButtons({ disabled, onPress }: { disabled: boolean; onPress: (provider: Provider) => void }) {
  // 카카오는 거의 한국에서만 쓰므로 다른 언어에서는 맨 뒤에 둔다.
  const others: Provider[] = Platform.OS === 'ios' ? (language === 'ko' ? ['google', 'apple'] : ['apple', 'google']) : ['google'];
  const providers: Provider[] = language === 'ko' ? ['kakao', ...others] : [...others, 'kakao'];
  return (
    <View style={styles.row}>
      {providers.map((provider) => {
        const { name, back, border, paths } = LOGOS[provider];
        const logo = SIZE * 0.44;
        const inset = (SIZE - logo) / 2;
        return (
          <Pressable
            key={provider}
            accessibilityRole="button"
            accessibilityLabel={t.login.with(name)}
            disabled={disabled}
            onPress={() => onPress(provider)}
            style={({ pressed }) => [styles.item, (pressed || disabled) && { opacity: 0.6 }]}
          >
            <View style={[styles.circle, { backgroundColor: back }, border ? { borderWidth: 1, borderColor: border } : null]}>
              <Svg
                width={logo}
                height={logo}
                viewBox="0 0 24 24"
                style={{ position: 'absolute', top: inset - (border ? 1 : 0), left: inset - (border ? 1 : 0) }}
                pointerEvents="none"
              >
                {paths.map(([d, color]) => (
                  <Path key={color} d={d} fill={color} />
                ))}
              </Svg>
            </View>
            <Text style={styles.label}>{name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: 28 },
  item: { alignItems: 'center', gap: 6 },
  circle: { width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  label: { fontFamily: HAND, letterSpacing: -0.8, fontSize: 17, color: INK },
});
