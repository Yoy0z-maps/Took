import { fetch } from 'expo/fetch';
import { language, locale, t } from '@/i18n';
import type { Gif } from './decorations';

/**
 * GIF를 찾아 주는 KLIPY. 약관에 따라 서버를 거치지 않고 앱이 바로 부르고, 파일을 저장하지 않고,
 * 받은 주소와 순서를 바꾸지 않는다. 누가 찾는지 알 수 있는 값(customer_id)은 보내지 않는다.
 */
const KEY = process.env.EXPO_PUBLIC_KLIPY_KEY;
/** 열쇠가 없으면 GIF 버튼을 보여 주지 않는다. */
export const hasGifs = Boolean(KEY);

export type GifKind = 'gifs' | 'stickers';
export interface FoundGif extends Gif {
  title: string;
  /** 목록에서 보여 줄 작은 파일. */
  preview: string;
}

interface File {
  url: string;
  width: number;
  height: number;
}
interface Item {
  slug: string;
  title?: string;
  type?: string;
  file?: Partial<Record<'hd' | 'md' | 'sm' | 'xs', { gif?: File }>>;
}

const REGION = { ko: 'KR', en: 'US', ja: 'JP', 'zh-Hans': 'CN', 'zh-Hant': 'TW' };
/** KLIPY는 ko_KR처럼 두 글자 언어와 나라로 받는다. */
const place = () => `${language.slice(0, 2)}_${/[-_]([A-Z]{2})\b/.exec(locale)?.[1] ?? REGION[language]}`;

/** 찾는 말이 없으면 지금 인기 있는 것을 준다. */
export async function findGifs(kind: GifKind, query: string, page: number): Promise<{ gifs: FoundGif[]; more: boolean }> {
  const params = new URLSearchParams({
    page: String(page),
    per_page: '24',
    locale: place(),
    content_filter: 'high',
    format_filter: 'gif',
  });
  if (query) params.set('q', query);
  let response;
  try {
    response = await fetch(`https://api.klipy.com/api/v1/${KEY}/${kind}/${query ? 'search' : 'trending'}?${params}`);
  } catch {
    throw new Error(t.common.noInternet);
  }
  const body: { result?: boolean; data?: { data?: Item[]; has_next?: boolean } } | null = await response.json().catch(() => null);
  if (!response.ok || !body?.result) throw new Error(t.decorate.gifFailed);
  const gifs = (body.data?.data ?? []).flatMap(({ slug, title, file }) => {
    // 그림 위에 작게 붙이므로 중간 크기면 된다.
    const big = file?.md?.gif ?? file?.hd?.gif ?? file?.sm?.gif;
    const small = file?.sm?.gif ?? file?.xs?.gif ?? big;
    if (!big?.width || !big.height || !small) return [];
    return [{ id: slug, url: big.url, ratio: big.width / big.height, title: title ?? '', preview: small.url }];
  });
  return { gifs, more: body.data?.has_next ?? false };
}
