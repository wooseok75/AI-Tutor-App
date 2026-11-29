import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color, Icon } from '../components/ui';
import { exampleQuestions } from './mockTutor';

export function Home({ start, voice, children }: { start: (photo: boolean, draft?: string) => void; voice(): void; children: React.ReactNode }) {
  return <ScrollView contentContainerStyle={s.page}>
    <View style={s.brand}><View style={s.logo}><Icon name="spark" tint="white" /></View><Text style={s.brandText}>AI 튜터</Text></View>
    <Text accessibilityRole="header" style={s.head}>어떤 문제가{ '\n' }궁금한가요?</Text>
    <Pressable accessibilityRole="button" onPress={() => start(true)} style={({ pressed }) => [s.photo, pressed && s.pressed]}>
      <View style={s.actionTop}><Icon name={Platform.OS==='web' ? 'image' : 'camera'} tint="#fff" size={31} /><Icon name="arrow" tint="#fff" /></View>
      <Text style={s.photoTitle}>사진으로 질문하기</Text>
      <Text style={s.photoSub}>{Platform.OS==='web' ? '갤러리나 PC에서 문제 이미지 파일을 선택하세요.' : '문제를 촬영하거나 갤러리에서 선택하세요.'}</Text>
    </Pressable>
    <Pressable accessibilityRole="button" onPress={() => start(false)} style={({ pressed }) => [s.textAction, pressed && s.pressed]}>
      <Icon name="pen" /><Text style={s.textTitle}>텍스트로 질문하기</Text><Icon name="arrow" />
    </Pressable>
    {Platform.OS!=='web' && <Pressable accessibilityRole="button" onPress={voice} style={s.row}><Icon name="mic" /><Text style={s.question}>음성으로 질문하기</Text><Icon name="arrow" size={16} /></Pressable>}
    {children}
    <Text style={s.section}>연습 문제로 시작하기</Text>
    {exampleQuestions.map((q, i) => <Pressable accessibilityRole="button" key={q} onPress={() => start(false, q)} style={({ pressed }) => [s.row, pressed && s.pressed]}>
      <Text style={s.subject}>{i === 0 ? '수학' : '영어'}</Text><Text style={s.question}>{q}</Text><Icon name="arrow" size={16} tint={color.muted} />
    </Pressable>)}
  </ScrollView>;
}
const s = StyleSheet.create({
  page: { padding: 22, paddingBottom: 32, gap: 12 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, logo: { padding: 7, borderRadius: 12, backgroundColor: color.blue },
  brandText: { fontSize: 18, fontWeight: '800', color: color.ink },
  head: { fontSize: 36, fontWeight: '800', color: color.ink, marginTop: 18, marginBottom: 10 },
  photo: { backgroundColor: color.blue, padding: 22, borderRadius: 22, gap: 6 },
  actionTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  photoTitle: { fontSize: 24, fontWeight: '800', color: '#fff' }, photoSub: { fontSize: 14, color: '#E6EEFF' },
  textAction: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20, borderRadius: 18, backgroundColor: color.pale },
  textTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: color.ink },
  section: { marginTop: 18, fontSize: 19, fontWeight: '700', color: color.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.line },
  subject: { fontSize: 13, fontWeight: '700', color: color.blue }, question: { flex: 1, fontSize: 15, color: color.ink }, pressed: { opacity: 0.75 },
});
