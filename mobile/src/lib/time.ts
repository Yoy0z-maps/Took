import { language, locale } from '@/i18n';

/** 영어는 나라마다 날짜 순서가 달라 달을 이름으로 적는다. */
const month = language === 'en' ? 'short' : 'numeric';

export const time = (iso: string) => new Date(iso).toLocaleString(locale, { month, day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 날짜 없이 시각만. */
export const clock = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });

/** "2026-12-29" → "12월 29일" */
export const dayLabel = (day: string) => new Date(`${day}T00:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric' });

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
