import { useMemo } from 'react';
import { Image, StyleSheet } from 'react-native';
import { renderImage, type Stroke } from '@/drawing/strokes';

/** 선으로 저장한 그림. 화면에 여러 장이 있어도 가볍도록 그림 파일로 바꿔 보여 준다. */
export function StrokesImage({ strokes, label, size = 720 }: { strokes: Stroke[]; label: string; size?: number }) {
  const uri = useMemo(() => `data:image/png;base64,${renderImage(strokes, size).encodeToBase64()}`, [strokes, size]);
  return <Image accessibilityLabel={label} source={{ uri }} style={styles.image} />;
}

const styles = StyleSheet.create({ image: { width: '100%', aspectRatio: 1, borderRadius: 14, backgroundColor: 'white' } });
