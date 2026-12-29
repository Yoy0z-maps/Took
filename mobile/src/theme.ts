import { Gaegu_700Bold } from '@expo-google-fonts/gaegu/700Bold';
import { LXGWWenKaiTC_700Bold } from '@expo-google-fonts/lxgw-wenkai-tc/700Bold';
import { YuseiMagic_400Regular } from '@expo-google-fonts/yusei-magic/400Regular';
import { ZCOOLKuaiLe_400Regular } from '@expo-google-fonts/zcool-kuaile/400Regular';
import { language, type Language } from '@/i18n';

/** 스케치북 느낌의 색과 글꼴. 글자는 연필, 강조는 크레용 색을 쓴다. */
export const INK = '#2B211A';
export const SOFT = '#7D6F5E';
export const PAPER = '#FFF6E3';
export const DOT = '#F0DDB6';
export const RED = '#F2603C';
export const CRAYON = { yellow: '#FFD36B', pink: '#FFC2C0', blue: '#B5DAF5', green: '#C6E6B6', purple: '#DACBF3' };

export const APP_NAME = 'Took!';

/** 로고는 어느 언어에서나 같은 글꼴로 쓴다. */
export const LOGO = 'Gaegu_700Bold';

/** 손글씨 느낌의 글꼴. 개구에는 일본어와 중국어가 없어 굵기와 분위기가 비슷한 것을 언어마다 고른다. */
export const HANDS = { Gaegu_700Bold, YuseiMagic_400Regular, ZCOOLKuaiLe_400Regular, LXGWWenKaiTC_700Bold };
const HAND_OF: Record<Language, keyof typeof HANDS> = {
  ko: 'Gaegu_700Bold',
  en: 'Gaegu_700Bold',
  ja: 'YuseiMagic_400Regular',
  'zh-Hans': 'ZCOOLKuaiLe_400Regular',
  'zh-Hant': 'LXGWWenKaiTC_700Bold',
};
export const HAND = HAND_OF[language];
/** 화면에서 쓰는 글꼴만 읽는다. 없는 글자는 휴대폰의 기본 글꼴로 보인다. */
export const FONTS = { [LOGO]: HANDS[LOGO], [HAND]: HANDS[HAND] };

const LIST = Object.values(CRAYON);
export const crayonAt = (i: number) => LIST[i % LIST.length];
