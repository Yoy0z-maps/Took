export const time = (iso: string) =>
  new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
