import { t } from '@/i18n';
import { time } from '@/lib/time';
/** 서버의 GET /groups/{id}/widget 응답. */
export interface WidgetResponse {
  state: 'PROMPT' | 'MY_TURN' | 'LATEST_DRAWING' | 'WAITING' | 'COMPLETED' | 'IDLE';
  group_id: string;
  group_name: string;
  text: string | null;
  drawing_url: string | null;
  blurred: boolean;
  drawing_by: string | null;
  active_nickname: string | null;
  nudge_available_at: string | null;
  next_open_at: string | null;
}

/** 위젯이 그대로 그리는 값. 위젯 안에서는 계산이나 통신을 하지 않는다. */
export type WidgetContent = {
  group: string;
  headline: string;
  detail: string;
  /** 앱과 위젯이 함께 읽는 폴더의 파일 주소. */
  image: string;
  /** 화면을 읽어 주는 기능이 그림 대신 읽는 말. */
  imageLabel: string;
  /** 비어 있으면 버튼이 없다. */
  button: string;
  url: string;
  buttonUrl: string;
};

const openTime = (iso: string | null) =>
  iso
    ? t.widget.next(time(iso))
    : '';

export function toContent(w: WidgetResponse, image: string): WidgetContent {
  const url = `took://groups/${w.group_id}`;
  const base = { group: w.group_name, image, imageLabel: t.widget.drawing, button: '', url, buttonUrl: `${url}?nudge=1` };
  const waitingFor = t.widget.doing(w.active_nickname ?? t.common.friend);
  switch (w.state) {
    case 'PROMPT':
      return { ...base, headline: w.text ?? '', detail: t.widget.first };
    case 'MY_TURN':
      return { ...base, headline: w.text ?? t.group.yourTurn, detail: w.text ? t.group.yourTurn : '' };
    case 'LATEST_DRAWING':
    case 'WAITING':
      return { ...base, headline: waitingFor, detail: '', button: t.widget.nudge };
    case 'COMPLETED':
      return { ...base, headline: t.widget.done, detail: openTime(w.next_open_at) };
    case 'IDLE':
      return {
        ...base,
        headline: w.next_open_at ? t.group.soon : t.group.invite,
        detail: openTime(w.next_open_at),
      };
  }
}
