import { Image, type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { t } from '@/i18n';
import { useAge } from '@/lib/age';
import { type Decoration, type Draft, isLight } from '@/lib/decorations';
import { CRAYON, HAND, INK, SOFT } from '@/theme';

interface ItemProps {
  item: Decoration;
  /** 그림 한 변의 길이. */
  size: number;
  selected?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/** 그림만 한 투명한 칸의 가운데에 놓고 칸을 옮긴다. 글자의 크기를 몰라도 가운데가 맞는다. */
function Item({ item, size, selected = false, onLayout }: ItemProps) {
  const at = { width: size, height: size, left: (item.x - 0.5) * size, top: (item.y - 0.5) * size };
  const font = item.size * size;
  const { gifs } = useAge();
  // 손글씨 글꼴에 맞춘 줄 높이에서는 이모지 아래가 잘릴 수 있어 휴대폰의 글꼴로 보여 준다.
  const hand = item.kind === 'GIF' || !item.text || /[\p{L}\p{N}]/u.test(item.text);
  return (
    <View pointerEvents="none" style={[styles.item, at, { transform: [{ rotate: `${item.angle}deg` }] }]}>
      <View onLayout={onLayout} style={selected && styles.selected}>
        {item.kind === 'GIF' && gifs !== 'ok' ? (
          // 나이가 어리거나 아직 동의하지 않았으면 KLIPY에서 파일을 받지 않고 자리만 보여 준다.
          <View accessibilityLabel={t.decorate.gif} style={[styles.hidden, { width: font, aspectRatio: item.ratio }]}>
            <Text allowFontScaling={false} style={{ fontFamily: HAND, fontSize: font * 0.25, color: SOFT }}>
              GIF
            </Text>
          </View>
        ) : item.kind === 'GIF' ? (
          <Image accessibilityLabel={t.decorate.gif} source={{ uri: item.url }} style={{ width: font, aspectRatio: item.ratio }} />
        ) : (
          <Text
            allowFontScaling={false}
            style={[
              hand && { fontFamily: HAND },
              { fontSize: font, lineHeight: font * 1.25, textAlign: 'center', color: item.color },
              item.fill && {
                backgroundColor: item.color,
                color: isLight(item.color) ? INK : 'white',
                paddingHorizontal: font * 0.35,
                borderRadius: font * 0.3,
                overflow: 'hidden',
              },
            ]}
          >
            {item.text || t.decorate.text}
          </Text>
        )}
      </View>
    </View>
  );
}

interface Props {
  items: Decoration[] | undefined;
  size: number;
}

/** 스토리 위에 붙인 글자, 이모지, GIF. 그림과 같은 자리에 겹쳐 놓는다. */
export function Decorations({ items, size }: Props) {
  // 꾸미기를 모르는 서버는 이 값을 주지 않는다.
  if (!items?.length) return null;
  return (
    <View pointerEvents="none" style={styles.layer}>
      {items.map((item, i) => (
        <Item key={i} item={item} size={size} />
      ))}
    </View>
  );
}

interface EditableProps {
  items: Draft[];
  size: number;
  selected: number | null;
  onSize: (key: number, width: number, height: number) => void;
}

export function EditableDecorations({ items, size, selected, onSize }: EditableProps) {
  return (
    <View pointerEvents="none" style={styles.layer}>
      {items.map((item) => (
        <Item
          key={item.key}
          item={item}
          size={size}
          selected={item.key === selected}
          onLayout={({ nativeEvent: { layout } }) => onSize(item.key, layout.width, layout.height)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderRadius: 14 },
  item: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  hidden: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: SOFT, borderRadius: 8, backgroundColor: 'white' },
  // 자리를 차지하지 않아야 고를 때 움직이지 않는다.
  selected: { outlineWidth: 2, outlineStyle: 'dashed', outlineColor: CRAYON.blue, outlineOffset: 3 },
});
