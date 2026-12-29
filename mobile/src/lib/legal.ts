import * as WebBrowser from 'expo-web-browser';

/** 약관과 개인정보처리방침은 web/ 폴더에 있고 GitHub Pages로 보여 준다. */
const SITE = 'https://yoy0z-maps.github.io/Took';

export const openTerms = () => WebBrowser.openBrowserAsync(`${SITE}/terms/`);
export const openPrivacy = () => WebBrowser.openBrowserAsync(`${SITE}/privacy/`);
