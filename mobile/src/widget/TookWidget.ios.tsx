import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  aspectRatio,
  background,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  resizable,
  strokeBorder,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import type { WidgetContent } from './content';

// 위젯 함수는 따로 떼어 실행되므로 상수도 모두 함수 안에 둔다.
const TookWidget = (props: WidgetContent, environment: WidgetEnvironment) => {
  'widget';
  const INK = '#2B211A';
  const SOFT = '#7D6F5E';
  // 연필로 두른 듯한 테두리.
  const line = (cornerRadius: number) =>
    strokeBorder({ content: INK, style: { lineWidth: 2 }, shape: 'roundedRectangle', cornerRadius });
  const small = environment.widgetFamily === 'systemSmall';
  const surface = [containerBackground('#FFF6E3', 'widget'), widgetURL(props.url)];
  const picture = (size: number) => (
    <Image
      uiImage={props.image}
      modifiers={[
        resizable(),
        aspectRatio({ contentMode: 'fit' }),
        frame({ width: size, height: size }),
      ]}
    />
  );

  if (small) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={surface}>
        {props.image ? (
          picture(88)
        ) : (
          <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(SOFT)]}>{props.group}</Text>
        )}
        <Text
          modifiers={[
            font({ size: props.image ? 14 : 24, weight: 'bold' }),
            foregroundStyle(INK),
            lineLimit(props.image ? 1 : 3),
          ]}
        >
          {props.headline}
        </Text>
      </VStack>
    );
  }
  return (
    <HStack spacing={14} modifiers={surface}>
      {props.image ? picture(122) : null}
      <VStack alignment="leading" spacing={6}>
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), foregroundStyle(SOFT)]}>{props.group}</Text>
        <Text
          modifiers={[
            font({ size: props.image ? 17 : 26, weight: 'bold' }),
            foregroundStyle(INK),
            lineLimit(2),
          ]}
        >
          {props.headline}
        </Text>
        {props.detail ? (
          <Text modifiers={[font({ size: 13 }), foregroundStyle(SOFT)]}>{props.detail}</Text>
        ) : null}
        {props.button ? (
          <Link destination={props.buttonUrl}>
            <Text
              modifiers={[
                font({ size: 14, weight: 'bold' }),
                foregroundStyle('#FFFFFF'),
                padding({ horizontal: 14, vertical: 8 }),
                background('#F2603C'),
                clipShape('roundedRectangle', 17),
                line(17),
              ]}
            >
              {props.button}
            </Text>
          </Link>
        ) : null}
      </VStack>
      <Spacer />
    </HStack>
  );
};

// 위젯 안에서는 휴대폰의 언어를 알 수 없어, 앱을 처음 열기 전에는 이름만 보여 준다.
export default createWidget<WidgetContent>('TookWidget', TookWidget, {
  group: '',
  headline: 'Took!',
  detail: '',
  image: '',
  imageLabel: '',
  button: '',
  url: 'took://',
  buttonUrl: 'took://',
});
