import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { Doodle, type DOODLES } from '@/components/sketch';
import { t } from '@/i18n';
import { APP_NAME, CRAYON, DOT, HAND, INK, LOGO, PAPER, SOFT } from '@/theme';

const icon = (name: keyof typeof DOODLES) =>
  function TabIcon({ focused }: { focused: boolean; color: ColorValue; size: number }) {
    return <Doodle name={name} fill={focused ? CRAYON.yellow : undefined} size={30} style={!focused && { opacity: 0.55 }} />;
  };

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: PAPER },
        headerShadowVisible: false,
        headerTintColor: INK,
        headerTitleAlign: 'center',
        headerTitleStyle: { fontFamily: HAND, fontSize: 22 },
        sceneStyle: { backgroundColor: PAPER },
        tabBarStyle: { backgroundColor: PAPER, borderTopColor: DOT, borderTopWidth: 2 },
        tabBarActiveTintColor: INK,
        tabBarInactiveTintColor: SOFT,
        tabBarLabelStyle: { fontFamily: HAND, letterSpacing: -0.6, fontSize: 14 },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: APP_NAME, headerTitleStyle: { fontFamily: LOGO, fontSize: 26 }, tabBarLabel: t.tabs.home, tabBarIcon: icon('house') }}
      />
      <Tabs.Screen name="groups" options={{ title: t.tabs.groups, tabBarIcon: icon('book') }} />
      <Tabs.Screen name="me" options={{ title: t.tabs.me, tabBarIcon: icon('face') }} />
    </Tabs>
  );
}
