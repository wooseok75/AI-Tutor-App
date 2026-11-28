export type Photo = { uri: string; width: number; height: number };
export type Rect = { originX: number; originY: number; width: number; height: number };

// 권한이 거부된 경우 네이티브 카메라나 사진 선택기를 열지 않는다.
export async function withPhotoPermission<T>(
  ask: () => Promise<{ granted: boolean; canAskAgain: boolean }>,
  launch: () => Promise<T>,
) {
  const permission = await ask();
  if (!permission.granted) {
    throw new Error(permission.canAskAgain ? '사진을 사용하려면 접근 권한을 허용해 주세요.' : '휴대폰 설정에서 카메라 또는 사진 접근 권한을 허용해 주세요.');
  }
  return launch();
}
// 원본은 호출자가 별도로 보관하고, 되돌리기용 JPEG는 최근 네 단계까지만 유지한다.
export function nextPhotoVersion(versions:Photo[], next:Photo){
  return [...versions.slice(-4),next];
}
