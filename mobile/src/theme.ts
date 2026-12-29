/** 스케치북 느낌의 색과 글꼴. 글자는 연필, 강조는 크레용 색을 쓴다. */
export const INK = '#2B211A';
export const SOFT = '#7D6F5E';
export const PAPER = '#FFF6E3';
export const DOT = '#F0DDB6';
export const RED = '#F2603C';
export const CRAYON = { yellow: '#FFD36B', pink: '#FFC2C0', blue: '#B5DAF5', green: '#C6E6B6', purple: '#DACBF3' };

export const HAND = 'Gaegu_700Bold';

const LIST = Object.values(CRAYON);
export const crayonAt = (i: number) => LIST[i % LIST.length];
