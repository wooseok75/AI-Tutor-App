import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { color, TabBar, tabs, type Tab } from './src/components/ui';
import { Home } from './src/features/Home';
import { Chat } from './src/features/Chat';
import { History, Recent } from './src/history/History';
import { Notebook } from './src/notebook/Notebook';
import { touch } from './src/notebook/store';
import { useChat } from './src/features/useChat';
import { sweepRecordings } from './src/features/voice/native';
import { DemoSettings } from './src/features/DemoSettings';
import { ParentSettings } from './src/features/parental/ParentSettings';
import { devicePolicy } from './src/features/parental/devicePolicy';
import { PinError, type Action, type PolicyView } from './src/features/parental/policy';

import { revokeTutorConsent, tutorApproved } from './src/services/tutorConsent';
import type { Mode } from './src/features/mockTutor';

function TutorConsentSetting({ onRevoke }: { onRevoke(): void }) {
  const read = () => { try { return tutorApproved(); } catch { return null; } };
  const [approved, setApproved] = useState(read);
  return <View style={s.card}><Text style={s.heading}>AI 과외 이용 동의</Text>
    <Text style={s.body}>{approved === null ? '기기 보안 저장소를 확인해 주세요.' : approved ? '질문 전송 및 조건부 학습 분석에 동의했어요.' : '다음 유료 질문 전에 이용 안내를 보여드려요.'}</Text>
    {approved !== false && <Text accessibilityRole="button" onPress={() => {
      try { revokeTutorConsent(); onRevoke(); setApproved(false); }
      catch { Alert.alert('동의를 변경하지 못했어요', '기기 보안 저장소를 확인해 주세요.'); }
    }}>동의 철회</Text>}</View>;
}

function TutorApp() {
  const [tab, setTab] = useState<Tab>('home');
  const [keyboard, setKeyboard] = useState(false);
  const chat = useChat();
  const [showHistory, setShowHistory] = useState(false);
  const [practice, setPractice] = useState(false);
  const {width}=useWindowDimensions();
  const wide = Platform.OS==='web' && width >= 900;
  const [noteId,setNoteId]=useState<string|null>(null);
  const webNavigation=useRef(false);
  useEffect(()=>{
    if(Platform.OS!=='web') return;
    const pop=(event:PopStateEvent)=>{
      webNavigation.current=true;
      const state=event.state?.tutor;
      setTab(state?.tab??'home');setShowHistory(!!state?.showHistory);setNoteId(state?.noteId??null);setPractice(!!state?.practice);
    };
    window.addEventListener('popstate',pop);
    return ()=>window.removeEventListener('popstate',pop);
  },[]);
  useEffect(()=>{
    if(Platform.OS!=='web') return;
    const current=window.history.state?.tutor;
    const tutor={tab,showHistory,noteId,practice};
    if(webNavigation.current){webNavigation.current=false;return;}
    if(current?.tab===tab && current.showHistory===showHistory && current.noteId===noteId && current.practice===practice) return;
    if(!current) window.history.replaceState({tutor},'');
    else window.history.pushState({tutor},'');
  },[tab,showHistory,noteId,practice]);
  function openRecords(forPractice=false) {
    setShowHistory(false);setNoteId(null);setPractice(forPractice);setTab('book');
  }
  function selectTab(next:Tab) {
    setShowHistory(false);setNoteId(null);setPractice(false);setTab(next);
  }
  function openNote(id:string) {
    chat.manageNote(()=>{touch(id);setNoteId(id);setShowHistory(false);setTab('book');});
  }
  function resume(id:string) {
    if (chat.openSession(id)) { setShowHistory(false); setVoiceEntry(false); setTab('chat'); }
  }
  const [voiceEntry, setVoiceEntry] = useState(false);
  useEffect(() => { try { sweepRecordings(); } catch { /* 다음 실행에서 다시 정리한다. */ } }, []);
  const [policy, setPolicy] = useState<PolicyView | null>(null);
  const [failed, setFailed] = useState(false);
  const { allowSolution } = chat;
  const publish = useCallback((value: PolicyView | null) => {
    allowSolution(value !== null && !value.locked);
    setPolicy(value); setFailed(value === null);
  }, [allowSolution]);
  const loadPolicy = useCallback(async () => {
    setFailed(false);
    try { publish(await devicePolicy.load()); } catch { publish(null); }
  }, [publish]);
  useEffect(() => { void loadPolicy(); }, [loadPolicy]);
  async function updatePolicy(action: Action, current: string, next: string) {
    try { publish(await devicePolicy.apply(action, current, next)); }
    catch (error) {
      if (!(error instanceof PinError)) publish(null);
      throw error;
    }
  }
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showHistory) { setShowHistory(false); return true; }
      if (tab==='book' && noteId) { setNoteId(null); return true; }
      if (tab === 'home') return false;
      setTab('home');
      return true;
    });
    return () => back.remove();
  }, [tab, showHistory, noteId]);
  function start(mode: Mode, draft?: string) {
    if (mode === '풀이' && !chat.canSolve) return;
    chat.reset();
    chat.setMode(mode);
    setVoiceEntry(false);
    if (draft) chat.setDraft(draft);
    setTab('chat');
  }
  // 화면 루트에서 키보드와 겹치는 높이만 보정한다. Android resize가 이미 줄인 공간은 중복 적용하지 않는다.
  return <KeyboardAvoidingView style={s.safe} behavior="padding" enabled={tab === 'chat'}>
    <StatusBar style="dark" />
    <SafeAreaView style={[s.frame,wide&&s.wide]} edges={keyboard && tab === 'chat' ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']}>
      {wide && <TabBar tab={tab} select={selectTab} sidebar/>}
      <View style={s.content}>
      {!!chat.demoNotice && <Text accessibilityLiveRegion="polite" style={s.body}>{chat.demoNotice}</Text>}
      {!!chat.storageError && <Text accessibilityRole="button" onPress={chat.refresh} style={s.body}>{chat.storageError} · 다시 확인</Text>}
      {showHistory && <History chat={chat} open={resume} close={()=>setShowHistory(false)}/>}
      {!showHistory && tab === 'home' && <Home start={start} canSolve={chat.canSolve} practice={()=>openRecords(true)} voice={() => { chat.reset(); setVoiceEntry(true); setTab('chat'); }}>
        <Recent chat={chat} open={resume} all={()=>openRecords()}/></Home>}
      {!showHistory && tab === 'chat' && <Chat chat={chat} voiceEntry={voiceEntry} openNote={openNote} history={()=>openRecords()} />}
      {!showHistory && tab==='book' && <Notebook chat={chat} id={noteId} open={openNote} close={()=>setNoteId(null)} resume={resume} practiceList={practice} manageSessions={()=>setShowHistory(true)}
        tutor={(id,draft,mock)=>{if(chat.openSession(id)){
          if(mock) chat.setOffline(true);
          chat.setMode('힌트');chat.setDraft(draft);setVoiceEntry(false);setTab('chat');
        }}}/>}
      {!showHistory && tab === 'user' && <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Text accessibilityRole="header" style={s.title}>{tabs[tab]}</Text>
          <DemoSettings offline={chat.offline} change={chat.setOffline} startChat={() => { chat.setMode('힌트'); setVoiceEntry(false); setTab('chat'); }} />
          {Platform.OS!=='web' && <View style={s.card}><Text style={s.heading}>대화 설정</Text><View style={s.row}><Text style={s.label}>기기 내 모의 답변</Text><Switch accessibilityLabel="기기 내 모의 답변" disabled={chat.status !== 'idle'} value={chat.offline} onValueChange={chat.setOffline} /></View>{__DEV__ && <View style={s.row}><Text style={s.label}>다음 답변에서 오류 재현</Text><Switch disabled={!chat.offline} accessibilityLabel="다음 답변에서 오류 재현" value={chat.failNext} onValueChange={chat.setFailNext} /></View>}<Text style={s.body}>기기 내 모의 답변을 켜면 서버 연결 없이 연습할 수 있어요.</Text></View>}
        <TutorConsentSetting onRevoke={chat.stopTutorRequests} />
        {tab === 'user' && <ParentSettings policy={policy} failed={failed} reload={loadPolicy} submit={updatePolicy} />}
      </ScrollView>}
      {!wide && !(tab === 'chat' && keyboard) && <TabBar tab={tab} select={selectTab} />}
      </View>
    </SafeAreaView>
  </KeyboardAvoidingView>;
}
export default function App() {
  return <SafeAreaProvider><TutorApp /></SafeAreaProvider>;
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' }, frame: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  wide: { maxWidth: 1200, flexDirection: 'row' }, content: { flex:1, minWidth:0 },
  page: { padding: 22, gap: 24 }, title: { fontSize: 30, color: color.ink, fontWeight: '800' },
  card: { padding: 20, gap: 12, backgroundColor: color.pale, borderRadius: 20 }, heading: { fontSize: 19, fontWeight: '700', color: color.ink },
  body: { fontSize: 15, lineHeight: 23, color: color.muted }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, label: { flex: 1, color: color.ink, fontSize: 16 },
});
