import { type ComponentRef, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { color, Icon, IconButton } from '../components/ui';
import { TutorAnswer } from '../components/TutorAnswer';
import { previewQuestion } from './renderSample';
import { type ChatState } from './useChat';

import { PhotoPreview } from '../components/PhotoPreview';
import { useImageTransfer } from './useImageTransfer';
import { useVoice } from './voice/useVoice';

export function Chat({ chat, voiceEntry, history, openNote }: { chat: ChatState; voiceEntry: boolean; history():void; openNote(id:string):void }) {
  const web = Platform.OS==='web';
  useImageTransfer(chat.status==='idle' && !chat.picking, chat.attachImage);
  const voice = useVoice(chat.offline, chat.failNext, () => chat.setFailNext(false), chat.addTranscript);
  const voiceBusy = voice.stage !== 'idle';
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const [inputHeight, setInputHeight] = useState(44);
  const scrollToLatest = () => list.current?.scrollToEnd({ animated: false });
  const { status, messages } = chat;
  const enabled = status === 'idle' && !voiceBusy && chat.draft.length <= 3900 && !chat.picking && (!!chat.draft.trim() || !!chat.photo);
  function send() {
    if (!enabled) return;
    chat.send();
    Keyboard.dismiss();
  }
  function newChat() {
    if (messages.length || chat.draft || chat.photo) {
      Alert.alert('새 학습을 시작할까요?', '보낸 대화는 학습 기록에 남아요. 작성 중인 초안은 비워져요.', [
        { text: '취소', style: 'cancel' }, { text: '새 학습', onPress: chat.reset },
      ]);
    } else chat.reset();
  }
  return <View style={s.flex}>
    <View style={s.header}><View style={s.flex}><Text numberOfLines={1} style={s.title}>{chat.current?.title || '새 학습'}</Text><Text style={s.caption}>{chat.mode === '풀이' ? '풀이 모드' : 'AI 과외 모드'} · {chat.offline ? '기기 내 모의 대화' : '서버 연결 모드'}</Text></View>
      <IconButton name="book" label="학습 기록" onPress={history}/>
      <Pressable accessibilityRole="button" accessibilityLabel="채팅 더보기" disabled={status === 'loading'} style={s.choice} onPress={() =>
        Alert.alert('답변 모드', chat.canSolve ? '다음 질문에 사용할 모드를 선택하세요.' : '풀이 모드를 사용하려면 마이페이지의 학부모 설정을 확인해 주세요.', [
          { text: '취소', style: 'cancel' }, { text: 'AI 과외 모드', onPress: () => chat.setMode('힌트') },
          ...(chat.canSolve ? [{ text: '풀이 모드', onPress: () => chat.setMode('풀이') }] : []),
        ])}><Text style={s.selectedText}>더보기</Text></Pressable>
      <IconButton name="plus" label="새 학습 시작" disabled={voiceBusy} onPress={newChat} /></View>
    {chat.current && <Pressable style={s.choice} accessibilityRole="button" onPress={()=>{
      const item=chat.current!;
      if (item.noteId) openNote(item.noteId); else chat.saveNote(item.id);
    }}><Text accessibilityLiveRegion="polite" style={s.selectedText}>{chat.current.noteId?'오답노트에 저장됨 · 열기':'오답노트에 저장'}</Text></Pressable>}
    <ScrollView ref={list} style={s.flex} contentContainerStyle={s.thread} keyboardShouldPersistTaps="handled" onLayout={scrollToLatest} onContentSizeChange={scrollToLatest}>
      {!messages.length && <View style={s.intro}><Icon name="spark" size={30} /><Text style={s.introTitle}>어디에서 막혔나요?</Text><Text style={s.body}>문제를 입력하거나 문제 사진을 첨부해 보세요.</Text></View>}
      {!messages.length && chat.offline && <Pressable accessibilityRole="button" onPress={() => chat.setDraft(previewQuestion)} style={s.choice}><Text style={s.selectedText}>수식 예시 입력</Text></Pressable>}
      {messages.map(m => <View key={m.id} style={[s.bubble, m.role === 'user' ? s.mine : [s.theirs, { width: '92%' }]]}>
        <Text style={[s.caption, m.role === 'user' && s.light]}>{m.role === 'user' ? '나' : 'AI 튜터'}</Text>
        {m.photo && <PhotoPreview photo={m.photo} />}
        {m.photo && m.offline===chat.offline && <Pressable accessibilityRole="button"
          onPress={()=>chat.selectPhotoId(m.id)}><Text style={s.light}>이 사진으로 추가 질문</Text></Pressable>}
        {m.missingPhoto && <Text style={s.light}>저장된 사진을 열 수 없어요.</Text>}
        {(m.status==='failed'||m.status==='cancelled') && <Text style={s.caption}>{m.status==='failed'?'생성 실패':'생성 중단'}</Text>}
        {!!m.text && (m.role === 'tutor'
          ? <TutorAnswer text={m.text} streaming={status === 'loading' && messages[messages.length - 1].id === m.id} />
          : <Text selectable style={[s.body, s.light]}>{m.text}</Text>)}
        {m.role==='tutor' && m.status==='complete' && m.id===messages.at(-1)?.id &&
          m.offline===chat.offline && status==='idle' && !voiceBusy &&
          <Pressable accessibilityRole="button" onPress={chat.regenerate}><Text style={s.selectedText}>답변 다시 생성</Text></Pressable>}
        {chat.analyses[m.id]?.confidence === '충분한 근거' && !!chat.analyses[m.id].review[0] &&
          <Text style={s.caption}>다시 살펴볼 개념 · {chat.analyses[m.id].review[0]}</Text>}
      </View>)}
      {status === 'loading' && <View style={s.inline}><ActivityIndicator color={color.blue} /><Text accessibilityLiveRegion="polite" style={s.caption}>{chat.phase}</Text><Pressable accessibilityRole="button" style={s.choice} onPress={chat.cancel}><Text style={s.selectedText}>생성 취소</Text></Pressable></View>}
      {status === 'error' && <View style={s.theirs}><Text accessibilityLiveRegion="polite" style={s.body}>{chat.error}</Text><Pressable accessibilityRole="button" onPress={chat.retry} style={s.choice}><Text style={s.selectedText}>다시 시도</Text></Pressable><Pressable accessibilityRole="button" onPress={chat.cancel} style={s.choice}><Text style={s.caption}>닫기</Text></Pressable></View>}
    </ScrollView>
    <View style={s.composer}>
      {!chat.photo && chat.selectedPhotoId!==null && <Pressable accessibilityRole="button" onPress={()=>chat.selectPhotoId(null)}><Text style={s.selectedText}>이전 문제 사진 첨부됨 · 해제</Text></Pressable>}
      {web && <Text style={s.caption}>파일을 끌어 놓거나 캡처한 이미지를 붙여넣을 수 있어요.</Text>}
      {!web && (voiceBusy ? <View style={s.inline}>
        {voice.stage !== 'recording' && <ActivityIndicator color={color.blue} />}
        <Text accessibilityLiveRegion="polite" style={s.caption}>{voice.stage === 'recording' ? `녹음 중 · ${voice.seconds} / 30초` : voice.stage === 'preparing' ? '녹음 준비 중…' : '글자로 변환 중…'}</Text>
        <Pressable accessibilityRole="button" onPress={voice.cancel} style={s.choice}><Text style={s.selectedText}>취소</Text></Pressable>
      </View> : (voice.notice || voiceEntry) ? <Text accessibilityLiveRegion="polite" style={s.caption}>{voice.notice || '마이크를 눌러 질문을 녹음하세요.'}</Text> : null)}
      {chat.draft.length > 3900 && <Text style={s.caption}>전송하려면 질문을 3,900자 이내로 줄여 주세요.</Text>}
      {chat.picking && <Text style={s.caption}>사진 준비 중…</Text>}
      {!web && chat.photoCandidate && <PhotoPreview photo={chat.photoCandidate} initialEdit onEdit={chat.confirmPhoto} onCancel={chat.cancelPhotoEdit}/>}
      {chat.photo && <View style={s.inline}><View style={s.flex}>{web ? <PhotoPreview photo={chat.photo} /> : <PhotoPreview photo={chat.photo} original={chat.originalPhoto??chat.photo} onEdit={chat.confirmPhoto} />}</View><IconButton name="image" label="사진 다시 선택" disabled={chat.picking} onPress={chat.choosePhoto} /><IconButton name="close" label="첨부 삭제" onPress={chat.clearPhoto} /></View>}
      <View style={s.inputRow}><IconButton name="image" label="문제 사진 첨부" disabled={chat.picking || voiceBusy} onPress={chat.choosePhoto} />
        {!web && <IconButton name={voice.stage === 'recording' ? 'stop' : 'mic'} primary={voice.stage === 'recording'}
          label={voice.stage === 'recording' ? '녹음 종료' : '음성 질문 녹음'} disabled={(voiceBusy && voice.stage !== 'recording') || status !== 'idle' || chat.picking}
          onPress={voice.stage === 'recording' ? voice.stop : voice.start} />}
        <TextInput accessibilityLabel="질문 입력" placeholder="질문을 입력하세요" placeholderTextColor={color.muted}
          {...(web && { blurOnSubmit: true, returnKeyType: 'send' as const, onSubmitEditing: send })}
          maxLength={3900} value={chat.draft} onChangeText={chat.setDraft} multiline textAlignVertical="top"
          onContentSizeChange={({ nativeEvent }) => setInputHeight(Math.ceil(nativeEvent.contentSize.height))}
          scrollEnabled={inputHeight >= 100}
          style={[s.input, { height: chat.draft ? Math.min(100, Math.max(44, inputHeight)) : 44 }]} />
        <IconButton primary name="send" label="질문 전송" disabled={!enabled} onPress={send} />
      </View>
    </View>
  </View>;
}
const s = StyleSheet.create({
  flex: { flex: 1 }, header: { paddingHorizontal: 20, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: color.line },
  title: { color: color.ink, fontSize: 22, fontWeight: '800' }, caption: { color: color.muted, fontSize: 13 }, thread: { padding: 16, gap: 14 },
  intro: { padding: 20, gap: 9, backgroundColor: color.pale, borderRadius: 20 }, introTitle: { color: color.ink, fontWeight: '700', fontSize: 22 },
  body: { fontSize: 16, lineHeight: 24, color: color.ink }, bubble: { padding: 14, gap: 6, borderRadius: 17, maxWidth: '92%' },
  mine: { backgroundColor: color.blue, alignSelf: 'flex-end' }, theirs: { backgroundColor: '#F2F5FA', alignSelf: 'flex-start', borderRadius: 17, padding: 14 }, light: { color: '#fff' },
  composer: { borderTopWidth: 1, borderColor: color.line, paddingHorizontal: 12, paddingVertical: 5, gap: 4 }, inline: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  choice: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: 15 }, active: { backgroundColor: color.pale }, selectedText: { color: color.blue, fontWeight: '700', fontSize: 13 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 }, input: { flex: 1, minHeight: 44, maxHeight: 100, backgroundColor: '#F4F6FA', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: color.ink },
  sample: { backgroundColor: '#F4F7FE', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 }, equation: { color: color.ink, fontSize: 20, fontWeight: '600' },
});
