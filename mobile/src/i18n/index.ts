import { getCalendars, getLocales } from 'expo-localization';
import { reloadAppAsync } from 'expo';
import { AppState, Platform } from 'react-native';
import { en } from './en';
import { ja } from './ja';
import { ko, type Texts } from './ko';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

/** 서버의 i18n.ts와 같은 이름을 쓴다. */
export type Language = 'ko' | 'en' | 'ja' | 'zh-Hans' | 'zh-Hant';
const TEXTS: Record<Language, Texts> = { ko, en, ja, 'zh-Hans': zhHans, 'zh-Hant': zhHant };

/** 휴대폰에서 고른 언어를 순서대로 보고, 앱에 있는 첫 언어를 쓴다. 하나도 없으면 영어다. */
function choose(): { language: Language; locale: string } {
  for (const { languageCode, languageScriptCode, regionCode, languageTag } of getLocales()) {
    if (languageCode === 'zh') {
      const traditional = languageScriptCode ? languageScriptCode === 'Hant' : ['TW', 'HK', 'MO'].includes(regionCode ?? '');
      return { language: traditional ? 'zh-Hant' : 'zh-Hans', locale: languageTag };
    }
    if (languageCode === 'ko' || languageCode === 'en' || languageCode === 'ja') return { language: languageCode, locale: languageTag };
  }
  return { language: 'en', locale: 'en' };
}

export const { language, locale } = choose();
export const t = TEXTS[language];
/** 그룹의 하루가 시작되는 곳. 그룹을 만들 때 서버에 보낸다. */
export const timeZone = () => getCalendars()[0]?.timeZone ?? null;

// iOS는 언어를 바꾸면 앱을 새로 켠다. Android는 그대로 두므로 돌아왔을 때 다시 켠다.
if (Platform.OS === 'android') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active' && choose().locale !== locale) reloadAppAsync();
  });
}

/** 문장과 문장 사이. 일본어와 중국어는 띄우지 않는다. */
export const SPACE = language === 'ko' || language === 'en' ? ' ' : '';
