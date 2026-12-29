import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { INK, Loading, PAPER, Problem, Screen } from '@/components/ui';
import { SessionProvider, useSession } from '@/lib/session';
import { refreshWidget } from '@/lib/widgetSync';
import { onNotificationOpened, onNotificationReceived, registerDevice } from '@/push';

function Navigation() {
  const { state, retry } = useSession();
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
      <Stack.Protected guard={ready}>
        <Stack.Screen name="index" options={{ title: '툭!' }} />
        <Stack.Screen name="groups/[id]" options={{ title: '' }} />
        {/* 옆으로 그리다가 뒤로 가지 않게 한다. */}
        <Stack.Screen name="turns/[id]" options={{ title: '내 차례', gestureEnabled: false }} />
        <Stack.Screen name="rounds/[id]" options={{ title: '결과' }} />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function Layout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SessionProvider>
        <StatusBar style="dark" />
        <Navigation />
      </SessionProvider>
    </GestureHandlerRootView>
  );
}
