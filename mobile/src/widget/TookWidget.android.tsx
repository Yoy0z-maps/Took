import { Box, Column, Image, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  cornerRadius,
  fillMaxSize,
  height,
  openURL,
  padding,
  paddingAll,
  size,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';
import type { WidgetContent } from './content';

// 위젯 함수는 따로 떼어 실행되므로 상수도 모두 함수 안에 둔다.
const TookWidget = (props: WidgetContent) => {
  'widget';
  const INK = '#2B211A';
  const SOFT = '#7D6F5E';
  return (
    <Row
      verticalAlignment="center"
      modifiers={[
        fillMaxSize(),
        background('#FFF6E3'),
        cornerRadius(20),
        paddingAll(14),
        openURL(props.url),
      ]}
    >
      {props.image ? (
        <Image
          source={{ uri: props.image }}
          contentScale="fit"
          contentDescription={props.imageLabel}
          modifiers={[size(112, 112)]}
        />
      ) : null}
      {props.image ? <Spacer modifiers={[width(14)]} /> : null}
      <Column>
        <Text color={SOFT} style={{ fontSize: 12 }}>
          {props.group}
        </Text>
        <Text color={INK} style={{ fontSize: props.image ? 17 : 24, fontWeight: 'bold' }}>
          {props.headline}
        </Text>
        {props.detail ? (
          <Text color={SOFT} style={{ fontSize: 13 }}>
            {props.detail}
          </Text>
        ) : null}
        {props.button ? <Spacer modifiers={[height(8)]} /> : null}
        {props.button ? (
          <Box
            modifiers={[
              background('#F2603C'),
              cornerRadius(18),
              padding(14, 8, 14, 8),
              openURL(props.buttonUrl),
            ]}
          >
            <Text color="#FFFFFF" style={{ fontSize: 14, fontWeight: 'bold' }}>
              {props.button}
            </Text>
          </Box>
        ) : null}
      </Column>
    </Row>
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
