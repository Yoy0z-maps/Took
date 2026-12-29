import { Gaegu_700Bold } from '@expo-google-fonts/gaegu/700Bold';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Loading, Problem, Screen } from '@/components/ui';
import { SessionProvider, useSession } from '@/lib/session';
import { refreshWidget } from '@/lib/widgetSync';
import { HAND, INK, PAPER } from '@/theme';
import { onNotificationOpened, onNotificationReceived, registerDevice } from '@/push';

function Navigation() {
  const { state, retry } = useSession();
  const { top } = useSafeAreaInsets();
  const ready = state === 'ready';

  useEffect(() => {
    if (!ready) return;
    registerDevice();
    const stopReceiving = onNotificationReceived(refreshWidget);
    const stopOpening = onNotificationOpened((url) => {
      const groupId = url.match(/^took:\/\/groups\/([0-9a-f-]+)/)?.[1];
      if (groupId) router.navigate({ pathname: '/groups/[id]', params: { id: groupId } });
    });
    const subscription = AppState.addEventListener('change', (s) => s === 'active' && refreshWidget());
    return () => {
      stopReceiving();
      stopOpening();
      subscription.remove();
    };
  }, [ready]);

  if (state === 'loading') return <Loading />;
  if (state === 'offline') {
    return (
      <Screen>
        {/* 헤더가 없는 화면이라 Android에서는 상태 막대를 직접 피한다. iOS는 스크롤이 알아서 피한다. */}
        {Platform.OS === 'android' ? <View style={{ height: top }} /> : null}
        <Problem error={new Error('서버에 연결하지 못했어요.')} onRetry={retry} />
      </Screen>
    );
  }
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: PAPER },
        headerShadowVisible: false,
        headerTintColor: INK,
        headerTitleStyle: { fontFamily: HAND, fontSize: 22 },
        headerBackButtonDisplayMode: 'minimal',
        contentStyle: { backgroundColor: PAPER },
      }}
    >
      <Stack.Protected guard={state === 'signedOut'}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={state === 'needsNickname'}>
        <Stack.Screen name="nickname" options={{ title: '닉네임' }} />
      </Stack.Protected>
      <Stack.Protected guard={state === 'needsTerms'}>
        <Stack.Screen name="terms" options={{ title: '약관 동의' }} />
      </Stack.Protected>
      <Stack.Protected guard={ready}>
        <Stack.Screen name="index" options={{ title: '툭!' }} />
        <Stack.Screen name="profile/index" options={{ title: '프로필' }} />
        <Stack.Screen name="profile/draw" options={{ title: '프로필 그리기' }} />
        <Stack.Screen name="profile/delete" options={{ title: '계정 삭제' }} />
        <Stack.Screen name="groups/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="groups/[id]/settings" options={{ title: '설정' }} />
        {/* 옆으로 그리다가 뒤로 가지 않게 한다. */}
        <Stack.Screen name="turns/[id]" options={{ title: '내 차례', gestureEnabled: false }} />
        <Stack.Screen name="rounds/[id]" options={{ title: '결과' }} />
        <Stack.Screen name="groups/[id]/games" options={{ title: '게임' }} />
        <Stack.Screen name="games/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="games/[id]/draw" options={{ title: '', gestureEnabled: false }} />
        <Stack.Screen name="games/[id]/share" options={{ title: '공유하기' }} />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function Layout() {
  // 글꼴을 못 읽어도 앱은 열려야 하므로 오류가 나면 기본 글꼴로 보여 준다.
  const [fontReady, fontError] = useFonts({ Gaegu_700Bold });
  if (!fontReady && !fontError) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SessionProvider>
        <StatusBar style="dark" />
        <Navigation />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}
