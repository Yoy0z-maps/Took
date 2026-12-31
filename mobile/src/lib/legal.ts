import * as WebBrowser from 'expo-web-browser';
import { language } from '@/i18n';

/** 약관과 개인정보처리방침의 공식 주소. 없는 언어는 페이지가 영어로 보여 준다. */
const open = (page: string) => WebBrowser.openBrowserAsync(`https://www.yoy0z-maps.com/apps/took/${page}?lang=${language}`);

export const openTerms = () => open('terms-of-use');
export const openPrivacy = () => open('privacy');
/** 앱에 들어간 오픈소스의 저작권 표시. 라이브러리나 글꼴을 바꾸면 web/licenses도 고친다. */
export const openLicenses = () => WebBrowser.openBrowserAsync('https://yoy0z-maps.github.io/Took/licenses/');
