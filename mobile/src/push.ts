import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './lib/api';
import { t } from '@/i18n';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const KEY = 'push-token';

/** 아직 알림을 받을지 묻지 않았으면 true. */
export async function shouldAskForPush(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).status === 'undetermined';
}

/** 이 기기를 내 푸시 기기로 등록한다. ask가 true면 필요할 때 권한을 묻는다. 허용하지 않았으면 아무것도 하지 않는다. */
export async function registerDevice(ask = false): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: t.push.channel,
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const { granted } = ask
    ? await Notifications.requestPermissionsAsync()
    : await Notifications.getPermissionsAsync();
  if (!granted) return;
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync();
    await api.saveDevice(token);
    localStorage.setItem(KEY, token);
  } catch (e) {
    // 푸시가 없어도 게임은 할 수 있다. 앱을 다시 켤 때 또 시도한다.
    console.warn('푸시를 등록하지 못했습니다.', e);
  }
}

/** 로그아웃하기 전에 부른다. 실패해도 로그아웃은 계속한다. */
export async function forgetDevice(): Promise<void> {
  const token = localStorage.getItem(KEY);
  if (!token) return;
  localStorage.removeItem(KEY);
  await api.removeDevice(token).catch((e) => console.warn('푸시 등록을 지우지 못했습니다.', e));
}

/** 앱을 보고 있을 때 온 알림. */
export function onNotificationReceived(run: () => void): () => void {
  const subscription = Notifications.addNotificationReceivedListener(run);
  return () => subscription.remove();
}

/** 알림을 눌렀을 때 payload의 url(took://groups/...)을 돌려준다. 꺼진 앱을 연 알림도 포함한다. */
export function onNotificationOpened(open: (url: string) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string') open(url);
  };
  handle(Notifications.getLastNotificationResponse());
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
