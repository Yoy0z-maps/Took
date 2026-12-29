import { Directory, File } from 'expo-file-system';
import { widgetsDirectory } from 'expo-widgets';
import { toContent, type WidgetResponse } from './content';
import TookWidget from './TookWidget';

/**
 * 위젯은 통신을 할 수 없으므로 앱이 그림을 내려받아 공유 폴더에 두고 위젯을 다시 그린다.
 * 파일 이름을 매번 바꿔 예전 그림이 남아 보이지 않게 한다.
 */
export function updateWidget(response: WidgetResponse, png: Uint8Array | null): void {
  let image = '';
  if (png) {
    const folder = new Directory(widgetsDirectory);
    const old = folder.list().filter((f) => f instanceof File && f.name.startsWith('drawing-'));
    const file = new File(folder, `drawing-${Date.now()}.png`);
    file.create();
    file.write(png);
    image = file.uri;
    TookWidget.updateSnapshot(toContent(response, image));
    old.forEach((f) => f.delete());
    return;
  }
  TookWidget.updateSnapshot(toContent(response, image));
}
