import { useMemo, useState } from 'react';
import { Alert, Image, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PhotoPreview } from '../components/PhotoPreview';
import { TutorAnswer } from '../components/TutorAnswer';
import { color, Icon } from '../components/ui';
import type { ChatState } from '../features/useChat';
import type { Message } from '../features/mockTutor';
import { restore, type Summary } from '../history/store';
import { analyzeNote } from './detail';
import { conceptCards, filterNotes, noteContext, noteSummary, revision, verified, type WeakConcept, type Note, type Passage } from './model';
import * as store from './store';
import { Practice } from '../practice/Practice';
import { sets } from '../practice/store';
import { generate } from '../practice/service';
type TutorEntry = (id:string,draft:string,mock:boolean)=>void;

function Button({text,press,selected=false,disabled=false}:{text:string;press():void;selected?:boolean;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" accessibilityState={{selected,disabled}} disabled={disabled}
    style={[s.button,selected && s.selected,disabled && {opacity:0.55}]} onPress={press}>
    <Text style={s.link}>{text}</Text></Pressable>;
}
function remove(chat:ChatState,note:Note,after?:()=>void) {
  const message = '목록에서 이 노트를 숨겨요. 채팅에서 질문을 다시 저장하면 이전 연습 문제와 제출 기록을 이어 볼 수 있어요.';
  const confirmDelete = () => chat.manageNote(() => { store.deleteNote(note.id); after?.(); });
  // 웹에서도 삭제 확인과 취소가 동작하도록 브라우저 확인창을 사용한다.
  if (Platform.OS === 'web') {
    if (window.confirm('오답노트에서 삭제할까요?\n\n' + message)) confirmDelete();
    return;
  }
  Alert.alert('오답노트에서 삭제할까요?', message, [
    {text:'취소',style:'cancel'},{text:'노트 삭제',style:'destructive',onPress:confirmDelete}]);
}
function Bubble({m}:{m:Message}) {
  return <View style={s.card}><Text style={s.meta}>{m.role==='user'?'나':'AI 튜터'}
    {m.inputs?.includes('voice')?' · 음성 입력':''}{m.role==='tutor' && m.mode==='풀이'?' · 저장된 풀이':''}
    {m.status==='cancelled'?' · 생성 중단':m.status==='failed'?' · 생성 실패':''}</Text>
    {m.photo && <PhotoPreview photo={m.photo}/>}
    {m.missingPhoto && <Text>사진을 열 수 없어요.</Text>}
    {!!m.text && (m.role==='user'?<Text selectable>{m.text}</Text>:<TutorAnswer text={m.text} streaming={false}/>)}</View>;
}
export function Notebook({chat,id,open,close,resume,tutor}:{chat:ChatState;id:string|null;open(id:string):void;close():void;resume(id:string):void;tutor:TutorEntry}) {
  const [query,setQuery]=useState('');
  const sessions=new Map<string,ReturnType<typeof restore>>();
  const rows=chat.notes.flatMap(note=>{
    const session=chat.items.find(s=>s.id===note.session);
    if (!session) return [];
    try {
      if(!sessions.has(note.session)) sessions.set(note.session,restore(note.session));
      const saved=sessions.get(note.session)!;
      return [{note,session:noteSummary(note,session,saved.messages,saved.analyses)}];
    } catch { return [{note,session:{...session,title:'기록을 다시 확인해 주세요',thumbnail:null,concepts:''}}]; }
  });
  const current=rows.find(r=>r.note.id===id);
  if (current) return <Detail key={current.note.id} {...current} chat={chat} close={close} resume={resume} tutor={tutor}/>;
  const visible=filterNotes(rows,query,'','',false,'최근 저장순');
  return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
    <Text style={s.kicker}>내가 고른 문제만 다시 보기</Text>
    <Text accessibilityRole="header" style={s.title}>오답노트 <Text style={s.count}>{rows.length}</Text></Text>
    <Text style={s.description}>질문별로 저장하고, 선택한 문제로 유사 문제를 연습해요.</Text>
    {!rows.length ? <View style={s.empty}><Icon name="book" size={30}/><Text style={s.heading}>다시 풀고 싶은 문제를 모아보세요.</Text><Text style={s.description}>대화에서 각 질문 아래 ☆ 오답노트에 저장을 눌러주세요.</Text></View> : <>
      <TextInput style={s.input} accessibilityLabel="오답노트 검색" placeholder="제목 또는 핵심 개념 검색" value={query} onChangeText={setQuery}/>
      {!visible.length && <Text>조건에 맞는 노트가 없어요.</Text>}
      {visible.map(({note,session})=><View key={note.id} style={[s.card,s.noteRow]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${note.title || session.title} 오답노트 열기`}
          onPress={()=>open(note.id)} style={[s.cardBody,s.noteOpen]}>
          {!!session.thumbnail && <Image source={{uri:session.thumbnail}} style={s.thumb}/>}
          <View style={{flex:1,gap:4}}><Text numberOfLines={2} style={s.heading}>{note.title||session.title}</Text>
            <Text style={s.meta}>{note.state} · {new Date(note.saved).toLocaleDateString('ko-KR')} 저장</Text>
            <Text style={s.noteAction}>이 문제 복습하기 →</Text></View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`${note.title || session.title} 오답노트 삭제`}
          accessibilityHint="삭제하기 전에 확인창이 열려요." onPress={()=>remove(chat,note)}
          style={({pressed})=>[s.deleteButton,pressed && {opacity:0.6}]}>
          <Icon name="trash" tint="#C43B32" />
        </Pressable>
      </View>)}
    </>}
  </ScrollView>;
}

function ConceptCard({card, messages}: {card: WeakConcept; messages: Message[]}) {
  const [showEvidence, setShowEvidence] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const { latest, lastDifficulty } = card;
  const example = lastDifficulty.evidence.at(-1)?.quote;
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.heading}>{card.name}</Text>
    {example && <Text>내 풀이 · “{example}”</Text>}
    <Text>{card.understood?'이후 풀이에서 이해한 근거가 있었어요.':latest.data.confidence==='잠정적 판단'?'이 풀이에서 보인 어려움':'반복해 확인한 어려움'}{!card.understood && ' · '+lastDifficulty.data.error_type}</Text>
    {card.review.size>0 && <Text>다시 볼 개념 · {[...card.review].join(', ')}</Text>}
    <Button text={`근거 대화 ${showEvidence ? '접기' : '보기'} · ${card.evidence.size}개`}
      selected={showEvidence} press={()=>setShowEvidence(!showEvidence)}/>
    {showEvidence && messages.filter(m=>m.role==='user' ? card.evidence.has(m.id) : card.evidence.has(m.id-1))
      .map(m=><Bubble key={m.id} m={m}/>)}
    {showEvidence && <Button text={`분석 이력 ${showHistory ? '접기' : '보기'} · ${card.history.length}회`}
      selected={showHistory} press={()=>setShowHistory(!showHistory)}/>}
    {showEvidence && showHistory && card.history.map(({answer,data,evidence})=><View key={answer}>
      <Text style={s.meta}>응답 #{answer} · {data.state} · {data.confidence}</Text>
      <Text>{data.error_type} · 근거 {[...new Set(evidence.map(e=>e.message_id))].map(id=>`#${id}`).join(', ')}</Text>
    </View>)}
  </View>;
}

function Detail({note,session,chat,close,resume,tutor}:{note:Note;session:Summary;chat:ChatState;close():void;resume(id:string):void;tutor:TutorEntry}) {
  const [more,setMore]=useState(false);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [practice,setPractice]=useState(false);
  const [all,showAll]=useState(false);
  const saved=useMemo(()=>{
    try {
      const record=restore(session.id);
      return {...noteContext(note,record.messages,record.analyses), evidenceMessages:record.messages};
    } catch { return null; }
  },[session,note]);
  if (!saved) return <View style={s.page}><Text>학습 기록을 읽지 못했어요.</Text><Button text="목록으로" press={close}/></View>;
  const {messages,analyses,evidenceMessages}=saved;
  const observations=verified(evidenceMessages,analyses);
  const cards=conceptCards(observations);
  const first=messages[0], photo=messages.find(m=>m.photo)?.photo;
  const latest=messages.at(-1);
  const fresh=note.revision===revision(messages);
  let passages:Passage[]=[];
  try {
    const parsed=JSON.parse(note.detail || '[]');
    if (Array.isArray(parsed)) passages=parsed.filter(p=>p && Number.isInteger(p.id) && Number.isInteger(p.start) && Number.isInteger(p.end) && typeof p.section==='string');
  } catch { /* 원본 기록은 계속 열람할 수 있다. */ }
  const unique=(values:string[])=>[...new Set(values)].join(', ');
  async function analyze() {
    if (busy) return;
    setBusy(true);setNotice('');
    try {
      await analyzeNote(note,chat.offline,chat.failNext);
      if (chat.offline && chat.failNext) chat.setFailNext(false);
      chat.refresh();
    } catch {
      if (chat.offline && chat.failNext) chat.setFailNext(false);
      setNotice('상세 분석을 완료하지 못했어요. 저장된 기록은 그대로예요. 다시 시도해 주세요.');
    } finally {setBusy(false);}
  }
  async function openPractice(){
    if(busy) return;
    setBusy(true);setNotice('');
    try {
      if(!sets(note.id).length) await generate(note,session,chat.offline,chat.failNext);
      setPractice(true);
    } catch(e) {
      setNotice(e instanceof Error && /[가-힣]/.test(e.message)?e.message:'서버 연결과 저장 공간을 확인해 주세요.');
    } finally {setBusy(false);if(chat.failNext)chat.setFailNext(false);}
  }
  if(practice) return <Practice chat={chat} note={note} session={session} close={()=>setPractice(false)} tutor={tutor}/>;
  return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
    <View style={s.row}><Button text="‹ 목록" press={close}/><Button text="이어서 과외하기" press={()=>resume(session.id)}/></View>
    <Text style={s.kicker}>저장한 질문 한 개를 기준으로 복습해요</Text>
    <Text accessibilityRole="header" style={s.title}>{note.title || session.title}</Text>
    <Button text="이 문제 노트 삭제" press={()=>remove(chat,note,close)}/>
    <Text style={s.heading}>저장한 문제</Text>{!!first?.text && <Text selectable style={s.problem}>{first.text}</Text>}
    {first?.missingPhoto && <Text style={s.description}>원본 사진을 찾을 수 없어요. 학습 기록과 저장된 연습은 계속 볼 수 있어요.</Text>}
    {photo && <PhotoPreview photo={photo}/>}
    <Text style={s.heading}>이 질문의 답변</Text>
    <Button text={all?'질문과 답변 접기':'질문과 답변 보기'} press={()=>showAll(!all)}/>
    {all && messages.map(m=><Bubble key={m.id} m={m}/>)}
    <Text style={s.heading}>AI 학습 분석</Text>
    {cards.length===0 && <Text>아직 오답 원인을 판단할 풀이 근거가 부족해요.</Text>}
    {cards.map(card=><ConceptCard key={card.name} card={card} messages={evidenceMessages}/>)}
    {cards.length===0 && observations.some(o=>o.data.understood.length>0) &&
      <Text>이해한 개념 · {unique(observations.flatMap(o=>o.data.understood))}</Text>}
    <Button text={more?'상세 분석 닫기':'상세 분석 보기'} press={()=>setMore(!more)}/>
    {more && <>
    {passages.map((p,i)=>{
      const m=messages.find(m=>m.id===p.id);
      return m && <View key={i} style={s.card}><Text style={s.meta}>{p.section}</Text>
        <TutorAnswer text={m.text.slice(p.start,p.end)} streaming={false}/></View>;
    })}
    <Button text={busy?'분석 중…':fresh?'최신 분석이 저장되어 있어요':note.detail?'분석 갱신':'AI 상세 분석'} press={analyze}
      disabled={busy||fresh||!latest||latest.status==='pending'}/>
    </>}
    <View style={s.practiceCard}><Text style={s.heading}>이 문제로 다시 연습하기</Text>
    <Text style={s.description}>선택한 질문의 내용과 사진을 기준으로 기본·응용 문제를 만들어요.</Text>
    <Button text={busy?'처리 중…':'유사 문제 2개 풀기'} selected disabled={busy} press={openPractice}/></View>
    {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
  </ScrollView>;
}
const s=StyleSheet.create({
  page:{padding:20,paddingBottom:32,gap:14,backgroundColor:color.canvas},row:{flexDirection:'row',flexWrap:'wrap',gap:6},title:{fontSize:27,lineHeight:37,fontWeight:'800',color:color.ink},
  kicker:{fontSize:13,fontWeight:'600',lineHeight:20,color:color.muted},count:{color:color.blue},description:{fontSize:14,lineHeight:22,color:color.muted},
  empty:{padding:22,borderRadius:18,backgroundColor:color.paper,gap:12,borderWidth:1,borderColor:color.line},problem:{fontSize:17,lineHeight:27,color:color.ink},
  practiceCard:{padding:18,gap:10,borderRadius:17,backgroundColor:color.pale,borderWidth:1,borderColor:'#B9CCEF'},noteAction:{color:color.blue,fontWeight:'700',fontSize:13,marginTop:3},
  heading:{fontSize:17,fontWeight:'700',color:color.ink},meta:{fontSize:13,color:color.muted},link:{color:color.blue,fontWeight:'600'},
  button:{minHeight:44,justifyContent:'center',paddingHorizontal:12,paddingVertical:11,alignSelf:'flex-start',borderRadius:10},selected:{backgroundColor:'#DFE9FE'},
  card:{borderColor:color.line,borderWidth:1,borderRadius:16,padding:15,gap:8,backgroundColor:color.paper},cardBody:{flexDirection:'row',gap:12},
  noteRow:{flexDirection:'row',alignItems:'center'},noteOpen:{flex:1,minWidth:0,alignItems:'center'},
  deleteButton:{minWidth:44,minHeight:44,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:'#FFF1F0'},
  thumb:{width:64,height:64,borderRadius:8},input:{padding:12,backgroundColor:color.pale,borderRadius:10,color:color.ink},
});
