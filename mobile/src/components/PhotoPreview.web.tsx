import { useState } from 'react';
import { Image, Modal, Pressable, Text, View } from 'react-native';
import type { Photo } from '../features/photoPolicy';

export function PhotoPreview({ photo }: { photo: Photo }) {
  const [open, setOpen] = useState(false);
  const [failedUri, setFailedUri] = useState('');
  return <>
    {failedUri === photo.uri ? <Text>첨부 이미지를 미리 볼 수 없어요.</Text> :
      <Pressable accessibilityRole="button" accessibilityLabel="첨부 이미지 미리보기" onPress={() => setOpen(true)}>
        <Image source={{ uri: photo.uri }} resizeMode="contain" style={{ width: 136, height: 90 }}
          onError={() => setFailedUri(photo.uri)} />
      </Pressable>}
    {open && <Modal visible onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, padding: 16, backgroundColor: 'white' }}>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)}><Text>닫기</Text></Pressable>
        <Image source={{ uri: photo.uri }} resizeMode="contain" style={{ flex: 1, width: '100%' }}
          onError={() => { setOpen(false); setFailedUri(photo.uri); }} />
      </View>
    </Modal>}
  </>;
}
