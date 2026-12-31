import { randomUUID } from 'expo-crypto';
import * as Device from 'expo-device';
import { fetch } from 'expo/fetch';
import { Dimensions, PixelRatio, Platform } from 'react-native';
import { language, locale, t } from '@/i18n';
import type { Gif } from './decorations';

/**
 * GIF를 찾아 주는 KLIPY. 약관에 따라 서버를 거치지 않고 앱이 바로 부르고, 파일을 저장하지 않고,
 * 받은 주소와 순서를 바꾸지 않는다.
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

/** 광고. 받은 크기대로 웹뷰에 띄운다. */
export interface Ad {
  id: string;
  ad: string;
  width: number;
  height: number;
}
export type Found = FoundGif | Ad;

interface File {
  url: string;
  width: number;
  height: number;
}
interface Item {
  slug: string;
  /** 아래 셋은 광고(type이 ad)에만 있다. content는 ad-iframe=1이면 주소다. */
  content?: string;
  width?: number;
  height?: number;
  title?: string;
  type?: string;
  file?: Partial<Record<'hd' | 'md' | 'sm' | 'xs', { gif?: File }>>;
}

const REGION = { ko: 'KR', en: 'US', ja: 'JP', 'zh-Hans': 'CN', 'zh-Hant': 'TW' };
/** KLIPY는 ko_KR처럼 두 글자 언어와 나라로 받는다. */
const place = () => `${language.slice(0, 2)}_${/[-_]([A-Z]{2})\b/.exec(locale)?.[1] ?? REGION[language]}`;

/** KLIPY가 광고에 요구하는 이용자 번호. 툭! 계정과 이어지지 않게 휴대폰에서 아무렇게나 만든다. */
const CUSTOMER = 'took.klipy';
export const forgetKlipy = () => localStorage.removeItem(CUSTOMER);
function customer() {
  const id = localStorage.getItem(CUSTOMER) ?? randomUUID();
  localStorage.setItem(CUSTOMER, id);
  return id;
}

/** 이 값들을 보낼 때만 광고가 온다. 광고 식별자(IDFA, ADID)와 통신사는 보내지 않는다. */
function adParams(width: number) {
  const screen = Dimensions.get('screen');
  const ratio = PixelRatio.get();
  return {
    customer_id: customer(),
    'ad-iframe': '1',
    'ad-min-width': '50',
    'ad-max-width': String(Math.floor(width)),
    'ad-min-height': '50',
    'ad-max-height': '250',
    'ad-os': Platform.OS,
    'ad-osv': Device.osVersion ?? '',
    'ad-make': (Device.manufacturer ?? '').toLowerCase(),
    'ad-model': Device.modelName ?? '',
    'ad-device-w': String(Math.round(screen.width * ratio)),
    'ad-device-h': String(Math.round(screen.height * ratio)),
    'ad-pxratio': String(ratio),
    'ad-language': language.slice(0, 2).toUpperCase(),
  };
}

/** 광고를 달라고 할 때 필요한 것. agent는 웹뷰의 User-Agent이고, 브라우저 모양이 아니면 광고가 오지 않는다. */
export interface AdSpace {
  width: number;
  agent: string;
}

/** 찾는 말이 없으면 지금 인기 있는 것을 준다. 광고를 받지 않을 사람은 space가 null이다. */
export async function findGifs(kind: GifKind, query: string, page: number, space: AdSpace | null): Promise<{ found: Found[]; more: boolean }> {
  const params = new URLSearchParams({
    page: String(page),
    per_page: '24',
    locale: place(),
    content_filter: 'high',
    format_filter: 'gif',
    ...(space && adParams(space.width)),
  });
  if (query) params.set('q', query);
  let response;
  try {
    response = await fetch(`https://api.klipy.com/api/v1/${KEY}/${kind}/${query ? 'search' : 'trending'}?${params}`, space ? { headers: { 'User-Agent': space.agent } } : undefined);
  } catch {
    throw new Error(t.common.noInternet);
  }
  const body: { result?: boolean; data?: { data?: Item[]; has_next?: boolean } } | null = await response.json().catch(() => null);
  if (!response.ok || !body?.result) throw new Error(t.decorate.gifFailed);
  const found = (body.data?.data ?? []).flatMap(({ slug, title, type, file, content, width, height }): Found[] => {
    if (type === 'ad') {
      if (!space || !width || !height || !content?.startsWith('https://')) return [];
      return [{ id: content, ad: content, width, height }];
    }
    // 그림 위에 작게 붙이므로 중간 크기면 된다.
    const big = file?.md?.gif ?? file?.hd?.gif ?? file?.sm?.gif;
    const small = file?.sm?.gif ?? file?.xs?.gif ?? big;
    if (!big?.width || !big.height || !small) return [];
    return [{ id: slug, url: big.url, ratio: big.width / big.height, title: title ?? '', preview: small.url }];
  });
  return { found, more: body.data?.has_next ?? false };
}
