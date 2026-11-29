import { useRef, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { nextPhotoVersion, type Photo, type Rect } from '../features/photoPolicy';
import { preparePhoto } from '../features/photos';
import { color } from './ui';

type Point = { x: number; y: number };
export function PhotoPreview({ photo: attachment, original=attachment, initialEdit=false, onEdit, onCancel }: {
  photo: Photo; original?:Photo; initialEdit?:boolean; onEdit?: (next: Photo) => void; onCancel?:()=>void
}) {
  const [open, show] = useState(initialEdit);
  const [versions, setVersions]=useState<Photo[]>([]);
  const [rect,setRect]=useState<Rect|null>(null);
  const processing=useRef(false);
  const photo=versions.at(-1)??attachment;
  const [failedUri,setFailedUri] = useState('');
  const [zoom, setZoom] = useState(false);
  const [crop, setCrop] = useState(false);
  const [first, setFirst] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState('');
  const [area, setArea] = useState({ width: 0, height: 0 });
  const ready = loaded === photo.uri;
  function imageError() {
    if (__DEV__) console.warn('[photo] preview decode failed', photo.width, photo.height);
    setFailedUri(photo.uri);
  }
  const scale = Math.min(area.width / photo.width, area.height / photo.height) * (zoom ? 2 : 1);
  const width = photo.width * scale, height = photo.height * scale;
  function dismiss() {
    if (processing.current) return;
    show(false); setLoaded(''); setZoom(false); setCrop(false); setFirst(null);setVersions([]);setRect(null);
  }
  function close(){if(!processing.current){dismiss();onCancel?.();}}
  async function edit(operation: 'rotate' | Rect) {
    if (!ready || !onEdit || processing.current) return;
    processing.current=true;setBusy(true);
    try {
      const next=await preparePhoto(photo, operation);
      setVersions(history=>nextPhotoVersion(history.length?history:[attachment],next)); setCrop(false); setFirst(null);setRect(null);
    }
    catch { Alert.alert('사진 편집 실패', '다른 영역을 선택하거나 사진을 다시 선택해 주세요.'); }
    finally { processing.current=false;setBusy(false); }
  }
  function corner(x: number, y: number) {
    if (!ready || !crop || busy) return;
    const point = { x: Math.min(photo.width, Math.max(0, Math.round(x / scale))),
      y: Math.min(photo.height, Math.max(0, Math.round(y / scale))) };
    if (!first || rect) { setFirst(point);setRect(null); return; }
    const selected = { originX: Math.min(first.x, point.x), originY: Math.min(first.y, point.y),
      width: Math.abs(first.x - point.x), height: Math.abs(first.y - point.y) };
    if (Math.min(selected.width, selected.height) < 16) { setFirst(null); return; }
    setRect(selected);
  }
  const button = (label: string, fn: () => void) => <Pressable accessibilityRole="button" disabled={busy} onPress={fn} style={s.button}><Text style={s.label}>{label}</Text></Pressable>;
  if (failedUri === photo.uri) return <View><Text style={s.hint}>사진을 읽을 수 없어요. 다시 첨부해 주세요.</Text>{onCancel && button('편집 취소',close)}</View>;
  return <>
    <Pressable onPress={() => show(true)} accessibilityRole="button" accessibilityLabel={onEdit ? '첨부 사진 확대 및 편집' : '문제 사진 확대'}>
      <Image source={{ uri: photo.uri }} onError={imageError} resizeMode="contain" style={{ width: 136, height: onEdit ? 64 : 104, borderRadius: 8, backgroundColor: color.pale }} />
    </Pressable>
    {open && <Modal visible onRequestClose={close}>
      <SafeAreaProvider style={s.page}><SafeAreaView style={s.page}>
        <View style={s.row}>{button(onEdit?'편집 취소':'닫기', close)}{button(zoom ? '화면에 맞추기' : '2배 확대', () => { setZoom(!zoom); setCrop(false); setFirst(null);setRect(null); })}
          {onEdit && button('90° 회전', () => void edit('rotate'))}
          {onEdit && button(crop ? '영역 선택 취소' : '자르기', () => { setCrop(!crop); setZoom(false); setFirst(null);setRect(null); })}
          {rect && button('자르기 적용',()=>void edit(rect))}
          {versions.length>1 && button('실행 취소',()=>{setVersions(v=>v.slice(0,-1));setFirst(null);setRect(null);setCrop(false);})}
          {onEdit && button('원본 복원',()=>{setVersions(v=>nextPhotoVersion(v.length?v:[attachment],original));setFirst(null);setRect(null);setCrop(false);setZoom(false);})}
          {onEdit && !crop && button('확인하고 첨부',()=>{if(ready && !processing.current){onEdit(photo);dismiss();}})}</View>
        {crop && <Text style={s.hint}>{rect?'선택 영역을 확인하고 자르기를 적용해 주세요.':first ? '반대쪽 모서리를 눌러 주세요.' : '남길 영역의 한쪽 모서리를 눌러 주세요.'}</Text>}
        {!ready && <Text style={s.hint}>사진을 읽는 중이에요…</Text>}
        {busy && <Text style={s.hint}>사진 처리 중…</Text>}
        <View style={{ flex: 1 }} onLayout={e => setArea(e.nativeEvent.layout)}>
          <ScrollView nestedScrollEnabled contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}>
              {width > 0 && height > 0 && <Pressable style={{ width, height }} onPress={e => corner(e.nativeEvent.locationX, e.nativeEvent.locationY)}>
                <Image pointerEvents="none" source={{ uri: photo.uri, width: photo.width, height: photo.height }}
                  resizeMode="contain" onLoad={()=>setLoaded(photo.uri)} onError={imageError} style={{ width, height }} />
                {first && <View pointerEvents="none" style={[s.dot, { left: first.x * scale - 5, top: first.y * scale - 5 }]} />}
                {rect && <View pointerEvents="none" style={{position:'absolute',borderColor:color.blue,borderWidth:2,left:rect.originX*scale,top:rect.originY*scale,width:rect.width*scale,height:rect.height*scale}}/>}
              </Pressable>}
            </ScrollView>
          </ScrollView>
        </View>
      </SafeAreaView></SafeAreaProvider>
    </Modal>}
  </>;
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 8 },
  button: { padding: 10, borderRadius: 12, backgroundColor: color.pale }, label: { color: color.blue, fontWeight: '700' },
  hint: { paddingHorizontal: 14, paddingVertical: 6, color: color.ink }, dot: { position: 'absolute', backgroundColor: color.blue, borderColor: '#fff', borderWidth: 1, width: 10, height: 10, borderRadius: 5 },
});
