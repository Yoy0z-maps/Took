import { Skia, type SkImage } from '@shopify/react-native-skia';
import { renderImage } from '@/drawing/strokes';
import { api } from '@/lib/api';
import { dayLabel, type GameEntry, type GameView } from '@/lib/games';
import { CRAYON } from '@/theme';
import type { CardSpec } from './card';

/** 공유할 수 있는 것은 내 그림과 게임의 최종 결과뿐이다. */
export interface Template {
  key: string;
  label: string;
  /** 서버에 남기는 공유 종류 */
  kind: 'MINE' | 'WINNER' | 'FINAL' | 'REVEAL';
  entry?: GameEntry;
}

export function templatesOf(game: GameView): Template[] {
  const { result } = game;
  if (!result) return [];
  const mine = result.entries.find((e) => e.mine && e.drawing_url);
  const list: Template[] = mine ? [{ key: 'mine', label: '내 그림', kind: 'MINE', entry: mine }] : [];
  if (game.status !== 'COMPLETED') return list;
  if (game.mode === 'BATTLE') {
    const winners = result.entries.filter((e) => e.winner && !e.mine && e.drawing_url);
    winners.forEach((entry, i) =>
      list.push({ key: entry.id, label: winners.length > 1 ? `우승작 ${i + 1}` : '오늘의 우승작', kind: 'WINNER', entry }),
    );
  } else if (game.mode === 'CHALLENGE') list.push({ key: 'final', label: '완성작', kind: 'FINAL' });
  else list.push({ key: 'reveal', label: '게임 결과', kind: 'REVEAL' });
  return list;
}

const COLOR = { BATTLE: CRAYON.yellow, CHALLENGE: CRAYON.blue, LIAR: CRAYON.purple };

async function load(entry: GameEntry): Promise<SkImage> {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(await api.image(entry.drawing_url!)));
  if (!image) throw new Error('그림을 읽을 수 없어요.');
  return image;
}

export interface Shown {
  name: boolean;
  group: boolean;
  date: boolean;
}

export async function specOf(game: GameView, template: Template, groupName: string): Promise<(shown: Shown) => CardSpec> {
  const result = game.result!;
  const { entry } = template;
  const base = { color: COLOR[game.mode] };
  const names = entry ? entry.nickname : template.kind === 'FINAL' ? result.entries.map((e) => e.nickname).join(', ') : '';
  const credit = (shown: Shown) =>
    [shown.name && names, shown.group && groupName, shown.date && dayLabel(game.round_date)].filter(Boolean).join(' · ');

  if (template.kind === 'FINAL') {
    const picture = renderImage(result.entries.flatMap((e) => e.strokes ?? []));
    const { ai } = result;
    return (shown) => ({
      ...base,
      eyebrow: `${result.entries.length}명이 ${game.draw_seconds}초씩 그린`,
      title: game.keyword ?? '',
      picture,
      sticker: ai?.state === 'DONE' ? { big: `${ai.score}점`, small: '툭AI 점수' } : undefined,
      comment: ai?.state === 'DONE' ? (ai.comment ?? undefined) : undefined,
      credit: credit(shown),
    });
  }
  if (template.kind === 'REVEAL') {
    return (shown) => ({
      ...base,
      eyebrow: '라이어 게임',
      title: result.liar_caught ? '라이어를 찾았다!' : '라이어의 승리!',
      picture: null,
      words: [
        { label: '진짜 제시어', text: game.keyword ?? '' },
        { label: '라이어가 받은 힌트', text: game.liar_hint ?? '' },
      ],
      credit: credit(shown),
    });
  }
  const picture = await load(entry!);
  const battle = game.mode === 'BATTLE';
  const small = entry!.friends_choice && entry!.ai_pick ? '모두의 픽' : entry!.friends_choice ? '친구들의 픽' : '툭AI의 픽';
  return (shown) => ({
    ...base,
    eyebrow: battle ? '오늘의 제시어' : entry!.role === 'LIAR' ? '사실 나는 라이어' : '라이어 게임 제시어',
    title: game.keyword ?? '',
    picture,
    sticker: battle && entry!.winner ? { big: '우승!', small } : battle && entry!.ai_pick ? { big: '픽!', small: '툭AI의' } : undefined,
    comment: battle && entry!.ai_pick ? (result.ai?.comment ?? undefined) : undefined,
    credit: credit(shown),
  });
}
