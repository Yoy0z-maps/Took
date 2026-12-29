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
          contentScale="crop"
          contentDescription="친구가 그린 그림"
          modifiers={[size(112, 112), cornerRadius(14)]}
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

export default createWidget<WidgetContent>('TookWidget', TookWidget, {
  group: '툭!',
  headline: '앱을 열어 시작해요',
  detail: '',
  image: '',
  button: '',
  url: 'took://',
  buttonUrl: 'took://',
});
