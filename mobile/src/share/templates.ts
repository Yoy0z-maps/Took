import { Skia, type SkImage } from '@shopify/react-native-skia';
import { renderImage } from '@/drawing/strokes';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import type { GameEntry, GameView } from '@/lib/games';
import { dayLabel } from '@/lib/time';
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
  const list: Template[] = mine ? [{ key: 'mine', label: t.share.mine, kind: 'MINE', entry: mine }] : [];
  if (game.status !== 'COMPLETED') return list;
  if (game.mode === 'BATTLE') {
    const winners = result.entries.filter((e) => e.winner && !e.mine && e.drawing_url);
    winners.forEach((entry, i) =>
      list.push({ key: entry.id, label: winners.length > 1 ? t.share.winnerNo(i + 1) : t.share.winner, kind: 'WINNER', entry }),
    );
  } else if (game.mode === 'CHALLENGE') list.push({ key: 'final', label: t.share.final, kind: 'FINAL' });
  else list.push({ key: 'reveal', label: t.share.reveal, kind: 'REVEAL' });
  return list;
}

const COLOR = { BATTLE: CRAYON.yellow, CHALLENGE: CRAYON.blue, LIAR: CRAYON.purple };

async function load(entry: GameEntry): Promise<SkImage> {
  const image = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(await api.image(entry.drawing_url!)));
  if (!image) throw new Error(t.image.cantRead);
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
      eyebrow: t.card.drawnBy(result.entries.length, game.draw_seconds),
      title: game.keyword ?? '',
      picture,
      sticker: ai?.state === 'DONE' ? { big: t.game.points(ai.score ?? 0), small: t.card.aiScore } : undefined,
      comment: ai?.state === 'DONE' ? (ai.comment ?? undefined) : undefined,
      credit: credit(shown),
    });
  }
  if (template.kind === 'REVEAL') {
    return (shown) => ({
      ...base,
      eyebrow: t.modes.LIAR.name,
      title: result.liar_caught ? t.game.caught : t.game.escaped,
      picture: null,
      words: [
        { label: t.card.realPrompt, text: game.keyword ?? '' },
        { label: t.card.liarHint, text: game.liar_hint ?? '' },
      ],
      credit: credit(shown),
    });
  }
  const picture = await load(entry!);
  const battle = game.mode === 'BATTLE';
  const small = entry!.friends_choice && entry!.ai_pick ? t.card.everyone : entry!.friends_choice ? t.game.friendsPick : t.game.aiPick;
  return (shown) => ({
    ...base,
    eyebrow: battle ? t.card.prompt : entry!.role === 'LIAR' ? t.card.iWasLiar : t.card.liarPrompt,
    title: game.keyword ?? '',
    picture,
    sticker: battle && entry!.winner ? { big: t.card.win, small } : battle && entry!.ai_pick ? { big: t.card.pick, small: t.card.aiOwn } : undefined,
    comment: battle && entry!.ai_pick ? (result.ai?.comment ?? undefined) : undefined,
    credit: credit(shown),
  });
}
