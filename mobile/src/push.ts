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
const ASKED = 'push-asked';

let asked: Promise<void> | undefined;

/** 앱을 처음 켤 때 한 번만 알림을 받을지 묻는다. 이미 답한 사람에게는 아무것도 띄우지 않는다. */
export function askForPush(): Promise<void> {
  asked ??= ask().catch((e) => console.warn('알림 권한을 묻지 못했습니다.', e));
  return asked;
}

async function ask() {
  // Android는 채널이 있어야 권한 창을 띄운다.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: t.push.channel,
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  // Android는 묻기 전에도 거절한 것으로 알려 주므로, 물어봤는지를 따로 적어 둔다.
  if (localStorage.getItem(ASKED)) return;
  const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (!granted && canAskAgain) await Notifications.requestPermissionsAsync();
  localStorage.setItem(ASKED, 'yes');
}

export const pushAllowed = async () => (await Notifications.getPermissionsAsync()).granted;

/** 이 기기를 내 푸시 기기로 등록한다. 알림을 허용하지 않았으면 아무것도 하지 않는다. */
export async function registerDevice(): Promise<void> {
  await askForPush();
  if (!(await pushAllowed())) return;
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

/** 알림을 눌렀을 때 payload의 url(took://groups/..., took://people/..., took://portraits)을 돌려준다. 꺼진 앱을 연 알림도 포함한다. */
export function onNotificationOpened(open: (url: string) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string') open(url);
  };
  handle(Notifications.getLastNotificationResponse());
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
