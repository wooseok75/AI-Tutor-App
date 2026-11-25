import { useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type Photo, type Rect } from '../features/photoPolicy';
import { preparePhoto } from '../features/photos';
import { color } from './ui';

type Point = { x: number; y: number };
export function PhotoPreview({ photo, onEdit }: { photo: Photo; onEdit?: (next: Photo) => void }) {
  const [open, show] = useState(false);
  const [failedUri,setFailedUri] = useState('');
  const [zoom, setZoom] = useState(false);
  const [crop, setCrop] = useState(false);
  const [first, setFirst] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);
  const [area, setArea] = useState({ width: 1, height: 1 });
  const scale = Math.min(area.width / photo.width, area.height / photo.height) * (zoom ? 2 : 1);
  const width = photo.width * scale, height = photo.height * scale;
  function close() {
    if (busy) return;
    show(false); setZoom(false); setCrop(false); setFirst(null);
  }
  async function edit(operation: 'rotate' | Rect) {
    if (!onEdit || busy) return;
    setBusy(true);
    try { onEdit(await preparePhoto(photo, operation)); setCrop(false); setFirst(null); }
    catch { Alert.alert('사진 편집 실패', '다른 영역을 선택하거나 사진을 다시 선택해 주세요.'); }
    finally { setBusy(false); }
  }
  function corner(x: number, y: number) {
    if (!crop || busy) return;
    const point = { x: Math.min(photo.width, Math.max(0, Math.round(x / scale))),
      y: Math.min(photo.height, Math.max(0, Math.round(y / scale))) };
    if (!first) { setFirst(point); return; }
    const rect = { originX: Math.min(first.x, point.x), originY: Math.min(first.y, point.y),
      width: Math.abs(first.x - point.x), height: Math.abs(first.y - point.y) };
    if (Math.min(rect.width, rect.height) < 16) { setFirst(null); return; }
    void edit(rect);
  }
  const button = (label: string, fn: () => void) => <Pressable accessibilityRole="button" disabled={busy} onPress={fn} style={s.button}><Text style={s.label}>{label}</Text></Pressable>;
  if (failedUri === photo.uri) return <Text style={s.hint}>사진을 읽을 수 없어요. 다시 첨부해 주세요.</Text>;
  return <>
    <Pressable onPress={() => show(true)} accessibilityRole="button" accessibilityLabel={onEdit ? '첨부 사진 확대 및 편집' : '문제 사진 확대'}>
      <Image source={{ uri: photo.uri }} onError={()=>setFailedUri(photo.uri)} resizeMode="contain" style={{ width: 136, height: onEdit ? 64 : 104, borderRadius: 8, backgroundColor: color.pale }} />
    </Pressable>
    {open && <Modal visible onRequestClose={close}>
      <SafeAreaView style={s.page}>
        <View style={s.row}>{button('닫기', close)}{button(zoom ? '화면에 맞추기' : '2배 확대', () => { setZoom(!zoom); setCrop(false); setFirst(null); })}
          {onEdit && button('90° 회전', () => void edit('rotate'))}
          {onEdit && button(crop ? '자르기 취소' : '자르기', () => { setCrop(!crop); setZoom(false); setFirst(null); })}</View>
        {crop && <Text style={s.hint}>{first ? '반대쪽 모서리를 눌러 잘라 주세요.' : '남길 영역의 한쪽 모서리를 눌러 주세요.'}</Text>}
        {busy && <Text style={s.hint}>사진 처리 중…</Text>}
        <View style={{ flex: 1 }} onLayout={e => setArea(e.nativeEvent.layout)}>
          <ScrollView nestedScrollEnabled contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}>
              <Pressable style={{ width, height }} onPress={e => corner(e.nativeEvent.locationX, e.nativeEvent.locationY)}>
                <Image pointerEvents="none" source={{ uri: photo.uri }} style={{ width, height }} />
                {first && <View pointerEvents="none" style={[s.dot, { left: first.x * scale - 5, top: first.y * scale - 5 }]} />}
              </Pressable>
            </ScrollView>
          </ScrollView>
        </View>
      </SafeAreaView>
    </Modal>}
  </>;
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 8 },
  button: { padding: 10, borderRadius: 12, backgroundColor: color.pale }, label: { color: color.blue, fontWeight: '700' },
  hint: { paddingHorizontal: 14, paddingVertical: 6, color: color.ink }, dot: { position: 'absolute', backgroundColor: color.blue, borderColor: '#fff', borderWidth: 1, width: 10, height: 10, borderRadius: 5 },
});
