import { language } from '@/i18n';

/** 초대 링크가 가리키는 페이지. 미리보기 카드와 "앱에서 열기" 버튼이 있고, 블로그 저장소의 apps/took/invite가 만든다. */
const PAGE = 'https://www.yoy0z-maps.com/apps/took/invite/';

/** 미리보기 카드는 보낸 사람의 언어로 나온다. 읽어 가는 쪽은 받는 사람의 언어를 모른다. */
export const inviteUrl = (code: string) => `${PAGE}${code}?lang=${language}`;

/** 초대 링크(https)와 초대 페이지의 버튼(took://join?code=)에서 코드를 꺼낸다. 로그인 주소에도 code가 있으니 섞지 않는다. */
export const inviteCode = (url: string) =>
  url.match(/^(?:https:\/\/www\.yoy0z-maps\.com\/apps\/took\/invite\/|took:\/\/\/?join\?code=)([A-Za-z0-9]{6,12})(?![A-Za-z0-9])/)?.[1].toUpperCase();

let waiting: string | null = null;
let open: ((code: string) => void) | null = null;

export function receiveInvite(code: string) {
  if (open) open(code);
  else waiting = code;
}

/** 로그인과 가입이 끝난 뒤에 부른다. 그 전에 누른 초대는 기다렸다가 이때 연다. */
export function onInvited(show: (code: string) => void) {
  open = show;
  if (waiting) show(waiting);
  waiting = null;
  return () => {
    open = null;
  };
}
