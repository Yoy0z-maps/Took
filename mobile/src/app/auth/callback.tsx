import { Redirect } from 'expo-router';
import { Loading } from '@/components/ui';
import { useSession } from '@/lib/session';

// 로그인 뒤 돌아오는 주소. 로그인 처리는 lib/login.ts가 하고 여기서는 알맞은 화면으로 보낸다.
export default function Callback() {
  const { state } = useSession();
  if (state === 'signedOut') return <Redirect href="/login" />;
  if (state === 'needsNickname') return <Redirect href="/nickname" />;
  if (state === 'needsTerms') return <Redirect href="/terms" />;
  if (state === 'ready') return <Redirect href="/" />;
  return <Loading />;
}
