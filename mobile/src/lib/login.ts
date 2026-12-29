import * as Apple from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { supabase, SUPABASE_URL } from './supabase';
import { t } from '@/i18n';

const REDIRECT = 'took://auth/callback';

/**
 * 카카오에는 이메일을 요청하지 않는다. Supabase는 account_email을 늘 넣고 scopes 옵션은 거기에 더하기만 해서,
 * 요청 목록을 통째로 바꾸는 scope를 직접 보낸다. Supabase에서 이메일 없는 카카오 가입을 허용해야 한다.
 */
const KAKAO = { scope: 'profile_nickname profile_image' };

/** 이번에 로그인 화면의 안내를 보고 들어왔는지. 앱을 껐다 켜면 잊고, 그때는 약관 화면에서 다시 알린다. */
export const notice = { seen: false };

/** 브라우저에서 로그인하고 앱으로 돌아온다. 사용자가 닫으면 조용히 끝난다. */
export async function loginWithBrowser(provider: 'google' | 'kakao'): Promise<void> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: REDIRECT, skipBrowserRedirect: true, queryParams: provider === 'kakao' ? KAKAO : undefined },
  });
  if (error) throw error;
  const result = await WebBrowser.openAuthSessionAsync(data.url, REDIRECT);
  if (result.type !== 'success') return;
  const params = new URL(result.url).searchParams;
  const code = params.get('code');
  if (!code) throw new Error(t.login.failed);
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error) throw exchanged.error;
}

export async function loginWithApple(): Promise<void> {
  const nonce = Crypto.randomUUID();
  let credential;
  try {
    credential = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.EMAIL],
      nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce),
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
    throw e;
  }
  if (!credential.identityToken) throw new Error(t.login.failed);
  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce,
  });
  if (error) throw error;
}

/** 지금 계정이 Apple로 만든 것인가. */
export async function usesApple(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.app_metadata.provider === 'apple';
}

/** Apple 연결까지 끊으려면 새 인증 코드가 필요하다. 받을 수 없으면 null이고, 그래도 계정은 지울 수 있다. */
export async function appleCodeForDeletion(): Promise<string | 'CANCELLED' | null> {
  if (!(await Apple.isAvailableAsync())) return null;
  try {
    return (await Apple.signInAsync()).authorizationCode;
  } catch (e) {
    return (e as { code?: string }).code === 'ERR_REQUEST_CANCELED' ? 'CANCELLED' : null;
  }
}

/** 내 컴퓨터의 Supabase로 개발할 때만 이름으로 바로 로그인한다. */
export const canUseTestLogin = __DEV__ && /^http:\/\/(127\.0\.0\.1|localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(SUPABASE_URL);

export async function loginForTest(name: string): Promise<void> {
  if (!canUseTestLogin) return;
  const account = { email: `${name}@took.test`, password: `local-${name}-only` };
  const login = await supabase.auth.signInWithPassword(account);
  if (!login.error) return;
  const { error } = await supabase.auth.signUp(account);
  if (error) throw error;
}
