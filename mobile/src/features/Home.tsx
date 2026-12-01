import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color, Icon } from '../components/ui';
import { exampleQuestions, type Mode } from './mockTutor';

export function Home({ start, canSolve, voice, practice, children }: { start(mode: Mode, draft?: string): void; canSolve: boolean; voice(): void; practice():void; children: React.ReactNode }) {
  return <ScrollView contentContainerStyle={s.page}>
    <View style={s.brand}><View style={s.logo}><Icon name="spark" tint="white" /></View><Text style={s.brandText}>AI 튜터</Text></View>
    <View style={s.heading}><Text style={s.eyebrow}>나에게 맞는 학습 방식</Text>
      <Text accessibilityRole="header" style={s.head}>어떻게 풀어볼까요?</Text>
      <Text style={s.body}>모드를 고른 뒤 사진이나 글로 질문하세요.</Text></View>
    <Pressable accessibilityRole="button" accessibilityLabel="힌트 모드로 시작" onPress={() => start('힌트')} style={({ pressed }) => [s.mode, s.hint, pressed && s.pressed]}>
      <View style={s.top}><View style={s.tag}><Text style={s.tagText}>직접 풀어보고 싶을 때</Text></View><Icon name="spark" tint="#fff" size={28}/></View>
      <Text style={s.hintTitle}>힌트 모드</Text>
      <Text style={s.hintBody}>정답에 다가가도록 한 단계씩 도와줘요.</Text>
      <View style={s.bottom}><Text style={s.hintLink}>힌트 받으며 시작하기</Text><Icon name="arrow" tint="#fff" /></View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="풀이 모드로 시작" accessibilityState={{disabled:!canSolve}}
      disabled={!canSolve} onPress={() => { if (canSolve) start('풀이'); }} style={({ pressed }) => [s.mode, s.solution, pressed && s.pressed]}>
      <View style={s.top}><Text style={s.eyebrow}>풀이 과정을 확인하고 싶을 때</Text><Icon name="pen" size={28}/></View>
      <Text style={s.solutionTitle}>풀이 모드</Text>
      <Text style={s.body}>문제의 핵심부터 풀이와 정답까지 살펴봐요.</Text>
      <View style={s.bottom}><Text style={s.solutionLink}>{canSolve ? '풀이 확인하며 시작하기' : '학부모 설정에서 허용 후 이용'}</Text><Icon name={canSolve ? 'arrow' : 'lock'} /></View>
    </Pressable>
    <Pressable accessibilityRole="button" onPress={practice} style={({pressed})=>[s.mode,s.solution,pressed&&s.pressed]}>
      <View style={s.top}><Text style={s.solutionTitle}>연습 문제</Text><Icon name="book" size={26}/></View>
      <Text style={s.body}>복습 예정인 문제부터 다시 풀어 보세요.</Text>
      <View style={s.bottom}><Text style={s.solutionLink}>연습 문제 열기</Text><Icon name="arrow"/></View>
    </Pressable>
    {Platform.OS!=='web' && <Pressable accessibilityRole="button" onPress={voice} style={s.row}><Icon name="mic" /><Text style={s.question}>음성으로 질문하기 · 힌트 모드</Text><Icon name="arrow" size={16} /></Pressable>}
    {children}
    <View style={s.sectionTop}><Text style={s.section}>예시 문제로 시작하기</Text><Text style={s.eyebrow}>힌트 모드</Text></View>
    {exampleQuestions.map((q, i) => <Pressable accessibilityRole="button" key={q} onPress={() => start('힌트', q)} style={({ pressed }) => [s.example, pressed && s.pressed]}>
      <View style={s.subject}><Text style={s.subjectText}>{i === 0 ? '수학' : '영어'}</Text></View><Text style={s.question}>{q}</Text><Icon name="arrow" size={17}/>
    </Pressable>)}
  </ScrollView>;
}
const s = StyleSheet.create({
  page: { padding: 22, paddingBottom: 32, gap: 14, backgroundColor:color.canvas },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 }, logo: { padding: 7, borderRadius: 12, backgroundColor: color.blue },
  brandText: { fontSize: 18, fontWeight: '800', color: color.ink },
  heading:{gap:8,marginVertical:12},eyebrow:{fontSize:13,lineHeight:20,fontWeight:'600',color:color.muted},
  head:{fontSize:30,lineHeight:40,fontWeight:'800',color:color.ink},body:{fontSize:15,lineHeight:23,color:color.muted},
  mode:{padding:22,borderRadius:22,gap:8,borderWidth:1},hint:{backgroundColor:color.blue,borderColor:color.blue},solution:{backgroundColor:color.paper,borderColor:'#B9CBEA'},
  top:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,marginBottom:4},tag:{paddingHorizontal:10,paddingVertical:5,borderRadius:8,backgroundColor:'#1949B6'},tagText:{fontSize:12,fontWeight:'600',color:'#fff'},
  hintTitle:{fontSize:25,fontWeight:'800',color:'#fff'},hintBody:{fontSize:15,lineHeight:23,color:'#F1F5FF'},solutionTitle:{fontSize:25,fontWeight:'800',color:color.ink},
  bottom:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,marginTop:8},hintLink:{fontSize:14,fontWeight:'700',color:'#fff'},solutionLink:{fontSize:14,lineHeight:21,fontWeight:'700',color:color.blue,flexShrink:1},
  sectionTop:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:6,marginTop:8},section:{fontSize:19,fontWeight:'700',color:color.ink},
  row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:12},example:{flexDirection:'row',alignItems:'center',gap:10,padding:15,borderRadius:14,borderWidth:1,borderColor:color.line,backgroundColor:color.paper},
  subject:{backgroundColor:color.pale,paddingHorizontal:8,paddingVertical:5,borderRadius:7},subjectText:{fontSize:12,fontWeight:'700',color:color.blue},
  question:{flex:1,fontSize:15,lineHeight:23,color:color.ink},pressed:{opacity:0.78},
});
