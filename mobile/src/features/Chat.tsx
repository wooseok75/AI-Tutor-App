import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { color, Icon, IconButton } from '../components/ui';
import { TutorAnswer } from '../components/TutorAnswer';
import { previewQuestion } from './renderSample';
import { type ChatState } from './useChat';

import { PhotoPreview } from '../components/PhotoPreview';
import { useImageTransfer } from './useImageTransfer';
import { useVoice } from './voice/useVoice';
import { studyGroups, studyLabel } from '../notebook/model';

export function Chat({ chat, voiceEntry, history, openNote }: { chat: ChatState; voiceEntry: boolean; history():void; openNote(id:string):void }) {
  const web = Platform.OS==='web';
  useImageTransfer(chat.status==='idle' && !chat.picking && !chat.photoCandidate, chat.attachImage);
  const voice = useVoice(chat.offline, chat.failNext, () => chat.setFailNext(false), chat.addTranscript);
  const voiceBusy = voice.stage !== 'idle';
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const [inputHeight, setInputHeight] = useState(44);
  const scrollToLatest = () => list.current?.scrollToEnd({ animated: false });
  const { status, messages } = chat;
  const questionNotes = new Map(chat.notes.filter(n=>!n.archived && n.session===chat.current?.id).map(n=>[n.question,n]));
  let questionNumber = 0;
  const [modeOpen, setModeOpen] = useState(false);
  const modeDisabled = status === 'loading' || voiceBusy || chat.picking || !!chat.photoCandidate;
  useEffect(() => { setModeOpen(false); }, [modeDisabled, chat.current?.id]);
  function chooseMode(mode: ChatState['mode']) {
    if (modeDisabled || (mode === '풀이' && !chat.canSolve)) return;
    chat.setMode(mode);
    setModeOpen(false);
  }
  const enabled = status === 'idle' && !voiceBusy && chat.draft.length <= 3900 && !chat.picking && !chat.photoCandidate && (!!chat.draft.trim() || !!chat.photo);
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
    <View style={s.header}><View style={s.flex}>
      <Text numberOfLines={1} style={s.title}>{chat.current?.title || '새 학습'}</Text>
      <View style={s.modeLine}>
        <Pressable accessibilityRole="button" accessibilityLabel="답변 모드 선택"
          accessibilityState={{ expanded: modeOpen, disabled: modeDisabled }} disabled={modeDisabled}
          onPress={() => setModeOpen(value => !value)}
          style={({ pressed }) => [s.modeTrigger, (pressed || modeDisabled) && { opacity: 0.55 }]}>
          <Text style={s.selectedText}>{chat.mode === '풀이' ? '풀이 모드' : '힌트 모드'}</Text>
          <Icon name={modeOpen ? 'chevronUp' : 'chevronDown'} size={18} />
        </Pressable>
        <Text style={s.caption}>{chat.offline ? '기기 내 모의 대화' : '서버 연결 모드'}</Text>
      </View>
    </View>
      <IconButton name="book" label="학습 기록" onPress={history}/>
      <IconButton name="plus" label="새 학습 시작" disabled={voiceBusy} onPress={newChat} /></View>
    {modeOpen && <View style={s.modeMenu}>
      <Pressable accessibilityRole="button" accessibilityLabel="힌트 모드 선택"
        accessibilityState={{ selected: chat.mode === '힌트', disabled: modeDisabled }} disabled={modeDisabled}
        onPress={() => chooseMode('힌트')} style={[s.modeOption, chat.mode === '힌트' && s.active]}>
        <View style={s.flex}><Text style={s.selectedText}>힌트 모드</Text><Text style={s.caption}>힌트를 받으며 한 단계씩 풀어요.</Text></View>
        {chat.mode === '힌트' && <Text style={s.selectedText}>선택됨</Text>}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="풀이 모드 선택"
        accessibilityState={{ selected: chat.mode === '풀이', disabled: modeDisabled || !chat.canSolve }}
        disabled={modeDisabled || !chat.canSolve} onPress={() => chooseMode('풀이')}
        style={[s.modeOption, chat.mode === '풀이' && s.active, !chat.canSolve && { opacity: 0.55 }]}>
        <View style={s.flex}><Text style={s.selectedText}>풀이 모드</Text><Text style={s.caption}>문제의 풀이 과정을 확인해요.</Text></View>
        {chat.mode === '풀이' && <Text style={s.selectedText}>선택됨</Text>}
      </Pressable>
      {!chat.canSolve && <Text style={s.caption}>풀이 모드는 마이페이지의 학부모 설정에서 허용해 주세요.</Text>}
    </View>}
    <ScrollView ref={list} style={s.flex} contentContainerStyle={s.thread} keyboardShouldPersistTaps="handled" onLayout={scrollToLatest} onContentSizeChange={scrollToLatest}>
      {!messages.length && <View style={s.intro}><Icon name={chat.mode==='풀이'?'pen':'spark'} size={30} /><Text style={s.introTitle}>{chat.mode==='풀이'?'풀이가 궁금한 문제를 보내주세요.':'어디에서 막혔나요?'}</Text><Text style={s.body}>{chat.mode==='풀이'?'문제의 핵심과 풀이 과정을 차례로 설명해 드려요.':'정답에 다가가도록 한 단계씩 힌트를 드려요.'}</Text><Text style={s.caption}>사진 첨부와 글 입력을 모두 사용할 수 있어요.</Text></View>}
      {!messages.length && chat.offline && <Pressable accessibilityRole="button" onPress={() => chat.setDraft(previewQuestion)} style={s.choice}><Text style={s.selectedText}>수식 예시 입력</Text></Pressable>}
      {messages.map(m => {
        const note=m.role==='user' ? questionNotes.get(m.id) : undefined;
        const number=m.role==='user' ? ++questionNumber : questionNumber;
        return <View key={m.id} style={[s.message,m.role==='user' && s.userMessage]}>
        <View style={[s.bubble, m.role === 'user' ? s.mine : s.theirs]}>
        <Text style={[s.caption, m.role === 'user' && s.light]}>{m.role === 'user' ? `질문 ${number} · 나` : 'AI 튜터'}</Text>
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
        </View>
        {m.role==='user' && chat.current && <View style={s.studyActions}>
          {studyGroups.filter(([state])=>state!=='복습 중').map(([state,label])=>
            <Pressable key={state} accessibilityRole="button" accessibilityLabel={`질문 ${number} ${label}`}
              accessibilityState={{selected:note?.state===state}} disabled={!!chat.storageError}
              onPress={()=>{if(chat.current) chat.saveNote(chat.current.id,m.id,state);}}
              style={[s.bookmark,note?.state===state&&s.savedBookmark]}>
              <Text style={s.selectedText}>{label}</Text>
            </Pressable>)}
          {note && <Pressable accessibilityRole="button" accessibilityLabel={`질문 ${number} 학습 기록 열기`}
            onPress={()=>openNote(note.id)} style={s.bookmark}>
            <Text accessibilityLiveRegion="polite" style={s.selectedText}>{studyLabel(note.state)} · 기록 열기</Text>
          </Pressable>}
        </View>}
      </View>;})}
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
      {chat.photo && <View style={s.inline}><View style={s.flex}>{web ? <PhotoPreview photo={chat.photo} /> : <PhotoPreview photo={chat.photo} original={chat.originalPhoto??chat.photo} onEdit={chat.confirmPhoto} />}</View><IconButton name="image" label="사진 다시 선택" disabled={chat.picking || !!chat.photoCandidate} onPress={chat.choosePhoto} /><IconButton name="close" label="첨부 삭제" onPress={chat.clearPhoto} /></View>}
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
  modeLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8 },
  modeTrigger: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 6 },
  modeMenu: { marginHorizontal: 16, marginVertical: 8, padding: 8, gap: 4, borderWidth: 1, borderColor: color.line, borderRadius: 16, backgroundColor: color.paper },
  modeOption: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  title: { color: color.ink, fontSize: 22, fontWeight: '800' }, caption: { color: color.muted, fontSize: 13, lineHeight:20, flexShrink:1 }, thread: { padding: 16, gap: 18 },
  intro: { padding: 20, gap: 9, backgroundColor: color.pale, borderRadius: 20 }, introTitle: { color: color.ink, fontWeight: '700', fontSize: 22 },
  body: { fontSize: 16, lineHeight: 25, color: color.ink }, message:{alignItems:'flex-start',gap:5},userMessage:{alignItems:'flex-end'},
  bubble: { padding: 16, gap: 8, borderRadius: 17, maxWidth: '94%' },
  mine: { backgroundColor: color.blue }, theirs: { backgroundColor: '#F2F5FA', alignSelf: 'flex-start', borderRadius: 17, padding: 16, width:'94%' }, light: { color: '#fff' },
  bookmark:{minHeight:44,justifyContent:'center',paddingHorizontal:12,paddingVertical:8,borderRadius:11,borderWidth:1,borderColor:color.line,backgroundColor:color.paper},
  savedBookmark:{backgroundColor:color.pale,borderColor:'#ADC4F3'},studyActions:{flexDirection:'row',flexWrap:'wrap',gap:6,justifyContent:'flex-end'},
  composer: { borderTopWidth: 1, borderColor: color.line, paddingHorizontal: 12, paddingVertical: 5, gap: 4 }, inline: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  choice: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: 15 }, active: { backgroundColor: color.pale }, selectedText: { color: color.blue, fontWeight: '700', fontSize: 13 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 }, input: { flex: 1, minHeight: 44, maxHeight: 100, backgroundColor: '#F4F6FA', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: color.ink },
  sample: { backgroundColor: '#F4F7FE', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 }, equation: { color: color.ink, fontSize: 20, fontWeight: '600' },
});
