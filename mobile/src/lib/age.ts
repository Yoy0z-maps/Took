import { useSyncExternalStore } from 'react';
import { forgetKlipy } from './klipy';
import { useSession } from './session';

/** KLIPY의 GIF를 찾고 볼 수 있는 만 나이(John, 2026-12-31). KLIPY에는 미성년자라고 알리거나 비맞춤형 광고만 받는 방법이 없다. */
export const GIF_AGE = 18;

/** 태어난 해와 달. 이 휴대폰에만 저장하고 서버나 KLIPY로 보내지 않는다. */
export interface Born {
  year: number;
  month: number;
}

const keyOf = (userId: string) => `took.born.${userId}`;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const changed = () => listeners.forEach((listener) => listener());

export function saveBorn(userId: string, { year, month }: Born) {
  localStorage.setItem(keyOf(userId), `${year}-${month}`);
  changed();
}

/** KLIPY(미국)로 정보를 보내는 데 동의했는지. 광고는 따로 묻는다. */
export interface Consent {
  gifs: boolean;
  ads: boolean;
}
export const NO_CONSENT: Consent = { gifs: false, ads: false };
/** 안내 문장이 바뀌어 다시 물어야 하면 이름 끝의 번호를 올린다. */
const consentOf = (userId: string) => `took.klipyConsent1.${userId}`;
export function saveConsent(userId: string, { gifs, ads }: Consent) {
  // 광고는 GIF를 찾는 화면에만 있어, GIF에 동의하지 않으면 광고도 없다.
  if (gifs) localStorage.setItem(consentOf(userId), ads ? 'gifs,ads' : 'gifs');
  else localStorage.removeItem(consentOf(userId));
  if (!gifs || !ads) forgetKlipy();
  changed();
}

export function forgetAge(userId: string) {
  localStorage.removeItem(keyOf(userId));
  saveConsent(userId, NO_CONSENT);
}

/** 적은 해와 달이 있을 수 있는 때인지. */
export function readBorn(year: string, month: string, now = new Date()): Born | null {
  const born = { year: Number(year), month: Number(month) };
  if (!/^\d{4}$/.test(year) || !/^\d{1,2}$/.test(month) || born.month < 1 || born.month > 12) return null;
  const months = monthsSince(born, now);
  return months >= 0 && months <= 120 * 12 ? born : null;
}

const monthsSince = ({ year, month }: Born, now: Date) => (now.getFullYear() - year) * 12 + now.getMonth() + 1 - month;

/** 생일의 날짜는 묻지 않으므로, 태어난 달이 지나야 한 살을 더한 것으로 본다. */
export const isAtLeast = (age: number, born: Born, now = new Date()) => monthsSince(born, now) > age * 12;

interface Age {
  born: Born | null;
  consent: Consent;
  /** ask면 나이나 동의가 아직 없다. ok일 때만 KLIPY에 접속한다. */
  gifs: 'ask' | 'blocked' | 'ok';
  ads: boolean;
}

/** 내가 적은 나이와 동의로 GIF와 광고를 쓸 수 있는지. */
export function useAge(): Age {
  const { profile } = useSession();
  const read = (keyFor: (userId: string) => string) => () => (profile ? localStorage.getItem(keyFor(profile.user_id)) : null);
  const saved = useSyncExternalStore(subscribe, read(keyOf));
  const agreed = useSyncExternalStore(subscribe, read(consentOf));
  const consent = { gifs: agreed !== null, ads: agreed === 'gifs,ads' };
  const born = saved ? readBorn(...(saved.split('-') as [string, string])) : null;
  const gifs = born && !isAtLeast(GIF_AGE, born) ? 'blocked' : born && consent.gifs ? 'ok' : 'ask';
  return { born, consent, gifs, ads: gifs === 'ok' && consent.ads };
}
