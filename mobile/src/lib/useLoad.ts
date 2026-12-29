import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

const REFRESH_MS = 20_000;

/** 화면이 보이는 동안 처음 한 번, 앱으로 돌아올 때, 20초마다 불러온다. load는 useCallback으로 감싼다. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const value = await load();
      if (request !== latest.current) return;
      setData(value);
      setError(null);
    } catch (e) {
      if (request === latest.current) setError(e as Error);
    }
  }, [load]);

  // 로그인 직후 열린 화면에서는 useFocusEffect가 불리지 않는 일이 있어 상태로 확인한다.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    reload();
    const timer = setInterval(() => AppState.currentState === 'active' && reload(), REFRESH_MS);
    const subscription = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [focused, reload]);

  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };
  return { data, error, reload, refresh, refreshing };
}
