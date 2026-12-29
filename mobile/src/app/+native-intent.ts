import type { NativeIntent } from 'expo-router';
import { inviteCode, receiveInvite } from '@/lib/invite';

/** 초대 링크는 로그인하지 않은 사람도 누르므로, 바로 이동하지 않고 준비가 되면 _layout이 참여 화면을 연다. */
export const redirectSystemPath: NativeIntent['redirectSystemPath'] = ({ path, initial }) => {
  const code = inviteCode(path);
  if (!code) return path;
  receiveInvite(code);
  return initial ? '/' : null;
};
