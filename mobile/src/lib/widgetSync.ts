import { sketchbookPng } from '@/drawing/strokes';
import { hideWidget, updateWidget } from '@/widget/update';
import { api } from './api';

const KEY = 'widget-group';

/** 위젯은 마지막으로 연 그룹을 보여준다. */
export function showInWidget(groupId: string): Promise<void> {
  localStorage.setItem(KEY, groupId);
  return refreshWidget();
}

/** 위젯이 실패해도 게임은 계속할 수 있어야 하므로 오류를 화면에 올리지 않는다. */
export async function refreshWidget(): Promise<void> {
  const groupId = localStorage.getItem(KEY);
  if (!groupId) return hideWidget();
  try {
    const response = await api.widget(groupId);
    const png = response.drawing_url ? sketchbookPng(await api.image(response.drawing_url)) : null;
    if (localStorage.getItem(KEY) === groupId) updateWidget(response, png);
  } catch (e) {
    console.warn('위젯을 갱신하지 못했습니다.', e);
  }
}

export function clearWidget(): void {
  localStorage.removeItem(KEY);
  hideWidget();
}
