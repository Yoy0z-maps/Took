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
  /** 비어 있으면 버튼이 없다. */
  button: string;
  url: string;
  buttonUrl: string;
};

const openTime = (iso: string | null) =>
  iso
    ? `다음 제시어 ${new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric' })}`
    : '';

export function toContent(w: WidgetResponse, image: string): WidgetContent {
  const url = `took://groups/${w.group_id}`;
  const base = { group: w.group_name, image, button: '', url, buttonUrl: `${url}?nudge=1` };
  const waitingFor = `${w.active_nickname ?? '친구'}님이 하는 중`;
  switch (w.state) {
    case 'PROMPT':
      return { ...base, headline: w.text ?? '', detail: '오늘의 제시어, 네가 첫 번째야!' };
    case 'MY_TURN':
      return { ...base, headline: w.text ?? '네 차례야!', detail: w.text ? '네 차례야!' : '' };
    case 'LATEST_DRAWING':
    case 'WAITING':
      return { ...base, headline: waitingFor, detail: '', button: '툭! 재촉하기' };
    case 'COMPLETED':
      return { ...base, headline: '릴레이 완성!', detail: openTime(w.next_open_at) };
    case 'IDLE':
      return {
        ...base,
        headline: w.next_open_at ? '곧 시작해요' : '친구를 초대해요',
        detail: openTime(w.next_open_at),
      };
  }
}
