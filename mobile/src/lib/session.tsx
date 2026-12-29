import type { Session } from '@supabase/supabase-js';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError, type Profile } from './api';
import { supabase } from './supabase';
import { clearWidget } from './widgetSync';

interface SessionValue {
  /** loading: 확인 중 / offline: 프로필을 못 불러옴 */
  state: 'loading' | 'offline' | 'signedOut' | 'needsNickname' | 'ready';
  token: string;
  profile: Profile | null;
  setProfile: (profile: Profile) => void;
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
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const userId = session?.user.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'SIGNED_OUT') clearWidget();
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

  return (
    <Context
      value={{ state, token: session?.access_token ?? '', profile: profile ?? null, setProfile, retry }}
    >
      {children}
    </Context>
  );
}
