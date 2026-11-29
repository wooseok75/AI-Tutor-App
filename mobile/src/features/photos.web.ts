import type { Photo, Rect } from './photoPolicy';

export async function preparePhoto(source: Photo, action?: 'rotate' | Rect): Promise<Photo> {
  const image = new Image();
  image.src = source.uri;
  try { await image.decode(); }
  catch { throw Error('이 브라우저에서 사진을 읽지 못했어요. JPEG 또는 PNG로 다시 선택해 주세요.'); }
  const width = image.naturalWidth, height = image.naturalHeight;
  if (!width || !height || width * height > 64_000_000) throw Error('6400만 화소 이하의 사진을 선택해 주세요.');
  const canvas = document.createElement('canvas');
  const crop = action === 'rotate' ? undefined : action;
  const scale = Math.min(1, 2560 / Math.max(width, height));
  canvas.width = crop?.width ?? Math.round((action === 'rotate' ? height : width)*scale);
  canvas.height = crop?.height ?? Math.round((action === 'rotate' ? width : height)*scale);
  const ctx = canvas.getContext('2d', { alpha:false });
  if (!ctx) throw Error('브라우저에서 사진 편집을 시작할 수 없어요.');
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  if (action === 'rotate') {
    ctx.translate(canvas.width,0);
    ctx.rotate(Math.PI/2);
    ctx.drawImage(image,0,0,canvas.height,canvas.width);
  } else if (crop) {
    ctx.drawImage(image,crop.originX,crop.originY,crop.width,crop.height,0,0,canvas.width,canvas.height);
  } else ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for (const quality of [0.9,0.78]) {
    const uri=canvas.toDataURL('image/jpeg',quality);
    if(uri.startsWith('data:image/jpeg;base64,/9j/') && uri.split(',')[1].length <= 4*Math.ceil(4*1024*1024/3))
      return {uri,width:canvas.width,height:canvas.height};
  }
  throw Error('사진이 너무 커요. 문제 영역을 줄여 다시 선택해 주세요.');
}

export async function pickPhoto(camera:boolean):Promise<Photo|null>{
  const input=document.createElement('input');
  input.type='file';
  input.accept='image/*';
  if(camera) input.setAttribute('capture','environment');
  const file=await new Promise<File|null>(resolve=>{
    input.onchange=()=>resolve(input.files?.[0]??null);
    input.oncancel=()=>resolve(null);
    input.click();
  });
  if(!file) return null;
  if(file.size>32*1024*1024) throw Error('32 MiB 이하의 사진을 선택해 주세요.');
  const uri=URL.createObjectURL(file);
  try {return await preparePhoto({uri,width:0,height:0});}
  finally {URL.revokeObjectURL(uri);}
}
