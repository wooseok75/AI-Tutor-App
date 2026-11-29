import * as Picker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { withPhotoPermission, type Photo, type Rect } from './photoPolicy';

// 편집 결과는 메모리에서만 보관하고 네이티브 모듈이 만든 캐시 사본을 즉시 정리한다.
export async function preparePhoto(source: Photo, action?: 'rotate' | Rect): Promise<Photo> {
  if (source.uri.startsWith('file:') && !new File(source.uri).exists)
    throw new Error('선택한 사진 파일을 찾을 수 없어요. 다시 선택해 주세요.');
  const context = ImageManipulator.manipulate(source.uri, { maxWidth: 2560, maxHeight: 2560 });
  try {
    if (action === 'rotate') context.rotate(90);
    else if (action) context.crop(action);
    else if (Math.max(source.width, source.height) > 2560) {
      context.resize(source.width >= source.height ? { width: 2560 } : { height: 2560 });
    }
    const pixels = await context.renderAsync();
    try {
      for (const compress of [0.9, 0.78]) {
        const result = await pixels.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
        try {
          if (result.width > 0 && result.height > 0 && result.base64?.startsWith('/9j/') && result.base64.length <= 4 * Math.ceil(4 * 1024 * 1024 / 3)) {
            return { uri: 'data:image/jpeg;base64,' + result.base64, width: result.width, height: result.height };
          }
        } finally {
          new File(result.uri).delete();
        }
      }
      throw new Error('사진 용량이 커요. 문제에 더 가까이 다가가 다시 촬영해 주세요.');
    } finally { pixels.release(); }
  } finally { context.release(); }
}

export async function pickPhoto(camera: boolean): Promise<Photo | null> {
  const options: Picker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
  // Android 시스템 Photo Picker는 사용자가 선택한 한 장에 접근 권한을 부여한다.
  const gallery = () => Picker.launchImageLibraryAsync(options);
  const result = camera
    ? await withPhotoPermission(Picker.requestCameraPermissionsAsync, () => Picker.launchCameraAsync(options))
    : Platform.OS === 'android' ? await gallery() : await withPhotoPermission(Picker.requestMediaLibraryPermissionsAsync, gallery);
  if (result.canceled) return null;
  const asset = result.assets[0];
  try {
    if (!asset.width || !asset.height || asset.width * asset.height > 64_000_000 ||
        (asset.fileSize ?? 0) > 32 * 1024 * 1024 || (asset.mimeType && !asset.mimeType.startsWith('image/'))) {
      throw new Error('32 MiB, 6400만 화소 이하의 사진 한 장을 선택해 주세요.');
    }
    return await preparePhoto(asset);
  } finally {
    const cache = Paths.cache.uri.replace(/\/$/, '') + '/';
    if (asset.uri.startsWith(cache) && asset.uri.includes('/ImagePicker/')) {
      const file = new File(asset.uri);
      if (file.exists) file.delete();
    }
  }
}

export async function readImageFile(_file: globalThis.File): Promise<Photo> {
  throw Error('사진 선택기에서 이미지를 첨부해 주세요.');
}
