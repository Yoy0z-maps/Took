import { router } from 'expo-router';
import { Alert } from 'react-native';
import { t } from '@/i18n';
import type { Report } from './api';

/** 신고 화면을 연다. 만든 사람을 알면 함께 차단할 수 있다. 투표 중인 그림처럼 모르면 비워 둔다. */
export const openReport = (kind: Report['kind'], id: string, by?: { user_id: string; nickname: string }) =>
  router.push({ pathname: '/report', params: { kind, id, user: by?.user_id, name: by?.nickname } });

export const askBlock = (name: string, block: () => void) =>
  Alert.alert(t.safety.askBlock(name), t.safety.blockMeans, [
    { text: t.common.cancel, style: 'cancel' },
    { text: t.safety.block, style: 'destructive', onPress: block },
  ]);
