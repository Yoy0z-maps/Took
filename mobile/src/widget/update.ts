import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import { toContent, type WidgetContent, type WidgetResponse } from './content';
import TookWidget from './TookWidget';

/**
 * 위젯은 통신을 할 수 없으므로 앱이 그림을 내려받아 공유 폴더에 두고 위젯을 다시 그린다.
 * 파일 이름을 매번 바꿔 예전 그림이 남아 보이지 않게 한다.
 */
function show(content: (image: string) => WidgetContent, png: Uint8Array | null): void {
  const folder = new Directory(widgetsDirectory);
  const old = folder.exists
    ? folder.list().filter((f) => f instanceof File && f.name.startsWith('drawing-'))
    : [];
  let image = '';
  if (png) {
    const file = new File(folder, `drawing-${Date.now()}.png`);
    file.create({ intermediates: true });
    file.write(png);
    image = file.uri;
  }
  TookWidget.updateSnapshot(content(image));
  old.forEach((f) => f.delete());
}

export const updateWidget = (response: WidgetResponse, png: Uint8Array | null) =>
  show((image) => toContent(response, image), png);

/** 로그아웃하면 이전 사람의 그림과 그룹 이름을 지운다. */
export const hideWidget = () =>
  show(
    () => ({
      group: '툭!',
      headline: '친구와 시작해요',
      detail: '',
      image: '',
      button: '',
      url: 'took://',
      buttonUrl: '',
    }),
    null,
  );
