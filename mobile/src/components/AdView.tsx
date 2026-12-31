import { useEffect, useRef } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Note } from '@/components/ui';
import { t } from '@/i18n';
import type { Ad } from '@/lib/klipy';

/** 누른 뒤 이 시간 안에 옮겨 갈 때만 사람이 누른 것으로 본다. 광고가 저절로 브라우저를 여는 것을 막는다. */
const TAP_MS = 2000;

/** KLIPY가 준 광고 한 개. 누르면 앱 밖의 브라우저나 스토어에서 연다. */
export function AdView({ ad }: { ad: Ad }) {
  const touched = useRef(0);
  const open = (url: string) => {
    if (Date.now() - touched.current > TAP_MS || !/^(https?|market|itms-apps):/.test(url)) return;
    touched.current = 0;
    Linking.openURL(url).catch((e) => console.warn('광고를 열지 못했습니다.', e));
  };
  return (
    <View style={styles.ad}>
      <Note>{t.decorate.ad}</Note>
      <View style={{ width: ad.width, height: ad.height }} onTouchEnd={() => (touched.current = Date.now())}>
        <WebView
          source={{ uri: ad.ad }}
          // 쿠키를 남기지 않는다.
          incognito
          scrollEnabled={false}
          allowsInlineMediaPlayback
          setSupportMultipleWindows={false}
          originWhitelist={['*']}
          style={styles.web}
          onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
            if (url === ad.ad || url === 'about:blank' || isTopFrame === false) return true;
            open(url);
            return false;
          }}
        />
      </View>
    </View>
  );
}

let agent: string | null = null;
/** 전에 알아낸 웹뷰의 User-Agent. */
export const knownAgent = () => agent;

/** 이 휴대폰 웹뷰의 User-Agent를 알아낸다. 알아내지 못하면 빈 값을 주고, 그때는 광고 없이 찾는다. */
export function AgentProbe({ onAgent }: { onAgent: (agent: string) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onAgent(''), 3000);
    return () => clearTimeout(timer);
  }, [onAgent]);
  return (
    <View style={styles.probe}>
      <WebView
        source={{ html: '<script>window.ReactNativeWebView.postMessage(navigator.userAgent)</script>' }}
        onMessage={({ nativeEvent }) => onAgent((agent = nativeEvent.data))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ad: { alignItems: 'center', gap: 2 },
  probe: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  web: { flex: 1, backgroundColor: 'transparent' },
});
