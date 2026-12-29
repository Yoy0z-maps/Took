import { File } from 'expo-file-system';
import { squarePng } from '@/drawing/strokes';
import { api, type Me } from './api';
import { t } from '@/i18n';

/** 화면에 가장 크게 보이는 크기(약 130pt)의 두 배쯤. */
export const AVATAR_SIZE = 320;

export const saveAvatar = (image: Uint8Array): Promise<Me> => api.saveAvatar(squarePng(image, AVATAR_SIZE));

/** 사진첩에서 고른 사진. 취소하면 null. */
export async function pickPhoto(): Promise<Uint8Array | null> {
  // 네이티브 모듈이 없는 예전 빌드에서도 다른 화면은 열리도록 누를 때 불러온다.
  const picker = await import('expo-image-picker').catch(() => {
    throw new Error(t.profile.needUpdate);
  });
  const { assets } = await picker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, aspect: [1, 1], quality: 0.9 });
  return assets?.length ? new File(assets[0].uri).bytes() : null;
}
