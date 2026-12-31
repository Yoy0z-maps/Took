import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Loading, Problem, Screen } from '@/components/ui';
import { t } from '@/i18n';
import { onInvited } from '@/lib/invite';
import { SessionProvider, useSession } from '@/lib/session';
import { refreshWidget } from '@/lib/widgetSync';
import { FONTS, HAND, INK, PAPER } from '@/theme';
import { askForPush, onNotificationOpened, onNotificationReceived, registerDevice } from '@/push';

function Navigation() {
  const { state, retry } = useSession();
  const { top } = useSafeAreaInsets();
  const ready = state === 'ready';

  useEffect(() => {
    askForPush();
  }, []);

  useEffect(() => {
    if (!ready) return;
    registerDevice();
    const stopReceiving = onNotificationReceived(refreshWidget);
    const stopOpening = onNotificationOpened((url) => {
      const [, page, id] = url.match(/^took:\/\/(\w+)(?:\/([0-9a-f-]+))?/) ?? [];
      if (page === 'groups' && id) router.navigate({ pathname: '/groups/[id]', params: { id } });
      if (page === 'people' && id) router.navigate({ pathname: '/people/[id]', params: { id } });
      if (page === 'portraits') router.navigate('/portraits');
    });
    const stopInviting = onInvited((code) => router.navigate({ pathname: '/join', params: { code } }));
    const subscription = AppState.addEventListener('change', (s) => s === 'active' && refreshWidget());
    return () => {
      stopReceiving();
      stopOpening();
      stopInviting();
      subscription.remove();
    };
  }, [ready]);

  if (state === 'loading') return <Loading />;
  if (state === 'offline') {
    return (
      <Screen>
        {/* 헤더가 없는 화면이라 Android에서는 상태 막대를 직접 피한다. iOS는 스크롤이 알아서 피한다. */}
        {Platform.OS === 'android' ? <View style={{ height: top }} /> : null}
        <Problem error={new Error(t.common.offline)} onRetry={retry} />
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
        <Stack.Screen name="nickname" options={{ title: t.titles.nickname }} />
      </Stack.Protected>
      <Stack.Protected guard={state === 'needsTerms'}>
        <Stack.Screen name="terms" options={{ title: t.titles.terms }} />
      </Stack.Protected>
      <Stack.Protected guard={ready}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: '' }} />
        <Stack.Screen name="join" options={{ title: t.titles.join }} />
        <Stack.Screen name="friends" options={{ title: t.titles.friends }} />
        <Stack.Screen name="people/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="people/[id]/draw" options={{ title: '', gestureEnabled: false }} />
        <Stack.Screen name="posts/[id]" options={{ title: t.titles.post }} />
        <Stack.Screen name="portraits" options={{ title: t.people.portraits }} />
        <Stack.Screen name="stories/[id]" options={{ title: '' }} />
        <Stack.Screen name="stories/decorate" options={{ title: t.decorate.start, gestureEnabled: false }} />
        <Stack.Screen name="stories/new" options={{ title: t.stories.draw, gestureEnabled: false }} />
        <Stack.Screen name="notices" options={{ title: t.titles.notices }} />
        <Stack.Screen name="settings/index" options={{ title: t.common.settings }} />
        <Stack.Screen name="settings/profile" options={{ title: t.titles.profile }} />
        <Stack.Screen name="settings/draw" options={{ title: t.titles.drawProfile }} />
        <Stack.Screen name="settings/age" options={{ title: t.age.title }} />
        <Stack.Screen name="settings/blocks" options={{ title: t.safety.list }} />
        <Stack.Screen name="report" options={{ title: t.safety.title }} />
        <Stack.Screen name="settings/delete" options={{ title: t.titles.deleteAccount }} />
        <Stack.Screen name="groups/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="groups/[id]/settings" options={{ title: t.common.settings }} />
        {/* 옆으로 그리다가 뒤로 가지 않게 한다. */}
        <Stack.Screen name="turns/[id]" options={{ title: t.titles.turn, gestureEnabled: false }} />
        <Stack.Screen name="rounds/[id]" options={{ title: t.titles.result }} />
        <Stack.Screen name="groups/[id]/games" options={{ title: t.titles.games }} />
        <Stack.Screen name="games/[id]/index" options={{ title: '' }} />
        <Stack.Screen name="games/[id]/draw" options={{ title: '', gestureEnabled: false }} />
        <Stack.Screen name="games/[id]/share" options={{ title: t.titles.share }} />
      </Stack.Protected>
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function Layout() {
  // 글꼴을 못 읽어도 앱은 열려야 하므로 오류가 나면 기본 글꼴로 보여 준다.
  const [fontReady, fontError] = useFonts(FONTS);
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
