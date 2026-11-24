import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { color, Icon, TabBar, tabs, type Tab } from './src/components/ui';
import { Home } from './src/features/Home';
import { Chat } from './src/features/Chat';
import { useChat } from './src/features/useChat';

function TutorApp() {
  const [tab, setTab] = useState<Tab>('home');
  const [keyboard, setKeyboard] = useState(false);
  const chat = useChat();
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab === 'home') return false;
      setTab('home');
      return true;
    });
    return () => back.remove();
  }, [tab]);
  function start(photo: boolean, draft?: string) {
    if (photo) chat.setSample(true);
    if (draft) chat.setDraft(draft);
    setTab('chat');
  }
  return <SafeAreaView style={s.safe}>
    <StatusBar style="dark" />
    <KeyboardAvoidingView style={s.frame} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {tab === 'home' && <Home start={start} />}
      {tab === 'chat' && <Chat chat={chat} />}
      {(tab === 'book' || tab === 'user') && <ScrollView contentContainerStyle={s.page}>
        <Text accessibilityRole="header" style={s.title}>{tabs[tab]}</Text>
        {tab === 'book' ? <View style={s.card}><Icon name="book" size={28} /><Text style={s.heading}>저장된 문제가 없어요</Text><Text style={s.body}>오답노트 저장은 대화 기록 기능과 함께 제공할 예정이에요.</Text></View> :
          <View style={s.card}><Text style={s.heading}>모의 대화 설정</Text><View style={s.row}><Text style={s.label}>다음 답변에서 오류 재현</Text><Switch accessibilityLabel="다음 답변에서 오류 재현" value={chat.failNext} onValueChange={chat.setFailNext} /></View><Text style={s.body}>다음 질문에서 연결 오류와 재시도를 연습할 수 있어요.</Text></View>}
      </ScrollView>}
      {!(tab === 'chat' && keyboard) && <TabBar tab={tab} select={setTab} />}
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export default function App() {
  return <SafeAreaProvider><TutorApp /></SafeAreaProvider>;
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#fff' }, frame: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  page: { padding: 22, gap: 24 }, title: { fontSize: 30, color: color.ink, fontWeight: '800' },
  card: { padding: 20, gap: 12, backgroundColor: color.pale, borderRadius: 20 }, heading: { fontSize: 19, fontWeight: '700', color: color.ink },
  body: { fontSize: 15, lineHeight: 23, color: color.muted }, row: { flexDirection: 'row', alignItems: 'center', gap: 10 }, label: { flex: 1, color: color.ink, fontSize: 16 },
});
