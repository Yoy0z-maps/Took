import type { Session } from '@supabase/supabase-js';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError, type Me } from './api';
import { supabase } from './supabase';
import { clearWidget } from './widgetSync';

interface SessionValue {
  /** loading: 확인 중 / offline: 프로필을 못 불러옴 */
  state: 'loading' | 'offline' | 'signedOut' | 'needsNickname' | 'needsTerms' | 'ready';
  token: string;
  profile: Me | null;
  setProfile: (profile: Me) => void;
  retry: () => void;
}

const Context = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = useContext(Context);
  if (!value) throw new Error('SessionProvider가 없습니다.');
  return value;
}

export function SessionProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Me | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const userId = session?.user.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, next) => {
      setSession(next);
      if (!next) clearWidget();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setProfile(undefined);
    setOffline(false);
    if (!userId) return;
    let current = true;
    api.me().then(
      (me) => current && setProfile(me),
      (e) => {
        if (!current) return;
        if (e instanceof ApiError && e.code === 'NOT_FOUND') setProfile(null);
        else if (e instanceof ApiError && e.code === 'UNAUTHENTICATED') {
          supabase.auth.signOut({ scope: 'local' });
        } else setOffline(true);
      },
    );
    return () => {
      current = false;
    };
  }, [userId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  let state: SessionValue['state'] = 'ready';
  if (session === undefined) state = 'loading';
  else if (!session) state = 'signedOut';
  else if (offline) state = 'offline';
  else if (profile === undefined) state = 'loading';
  else if (!profile) state = 'needsNickname';
  // 예전 서버는 이 값을 주지 않는다. 그때는 묻지 않는다.
  else if (profile.terms_agreed === false || (profile.ai_notice_due ?? profile.ai_consent === false)) {
    state = 'needsTerms';
  }

  return (
    <Context
      value={{ state, token: session?.access_token ?? '', profile: profile ?? null, setProfile, retry }}
    >
      {children}
    </Context>
  );
}
