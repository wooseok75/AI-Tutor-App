import type { Photo } from './photoPolicy';

async function encodePhoto(uri: string): Promise<Photo> {
  const image = new Image();
  image.src = uri;
  try { await image.decode(); }
  catch { throw Error('이 브라우저에서 사진을 읽지 못했어요. JPEG 또는 PNG로 다시 선택해 주세요.'); }
  const width = image.naturalWidth, height = image.naturalHeight;
  if (!width || !height || width * height > 64_000_000) throw Error('6400만 화소 이하의 사진을 선택해 주세요.');
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 2560 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw Error('브라우저에서 사진을 첨부할 수 없어요.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.9,0.78]) {
    const uri=canvas.toDataURL('image/jpeg',quality);
    if(uri.startsWith('data:image/jpeg;base64,/9j/') && uri.split(',')[1].length <= 4*Math.ceil(4*1024*1024/3))
      return {uri,width:canvas.width,height:canvas.height};
  }
  throw Error('사진이 너무 커요. 문제 영역을 줄여 다시 선택해 주세요.');
}

export async function readImageFile(file: File): Promise<Photo> {
  if (!file.size || file.size > 32 * 1024 * 1024)
    throw Error('32 MiB 이하의 이미지 파일 한 장을 선택해 주세요.');
  if (file.type === 'image/svg+xml' || (file.type && !file.type.startsWith('image/')))
    throw Error('JPEG 또는 PNG 같은 이미지 파일을 선택해 주세요.');
  const uri = URL.createObjectURL(file);
  try { return await encodePhoto(uri); }
  finally { URL.revokeObjectURL(uri); }
}

export async function pickPhoto(_camera: boolean): Promise<Photo | null> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  const file = await new Promise<File | null>(resolve => {
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
  return file ? readImageFile(file) : null;
}
