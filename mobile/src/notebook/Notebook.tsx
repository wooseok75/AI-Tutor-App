import { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PhotoPreview } from '../components/PhotoPreview';
import { TutorAnswer } from '../components/TutorAnswer';
import { color } from '../components/ui';
import type { ChatState } from '../features/useChat';
import type { Message } from '../features/mockTutor';
import { restore, type Summary } from '../history/store';
import { analyzeNote } from './detail';
import { conceptCards, filterNotes, revision, verified, type WeakConcept, type Note, type Passage } from './model';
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
  Alert.alert('오답노트에서 삭제할까요?', '메모와 복습 상태, 연결된 연습 문제와 제출 기록이 삭제돼요. 원본 학습 기록과 별도 과외 대화는 계속 볼 수 있어요.', [
    {text:'취소',style:'cancel'},{text:'노트 삭제',style:'destructive',onPress:()=>chat.manageNote(()=>{store.deleteNote(note.id);after?.();})}]);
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
  const rows=chat.notes.flatMap(note=>{
    const session=chat.items.find(s=>s.id===note.session);
    return session?[{note,session}]:[];
  });
  const current=rows.find(r=>r.note.id===id);
  if (current) return <Detail key={current.note.id} {...current} chat={chat} close={close} resume={resume} tutor={tutor}/>;
  const visible=filterNotes(rows,query,'','',false,'최근 저장순');
  return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={s.title}>오답노트 · {rows.length}</Text>
    {!rows.length ? <Text>AI 과외나 학습 기록에서 다시 보고 싶은 문제를 저장해 보세요.</Text> : <>
      <TextInput style={s.input} accessibilityLabel="오답노트 검색" placeholder="제목 또는 핵심 개념 검색" value={query} onChangeText={setQuery}/>
      {!visible.length && <Text>조건에 맞는 노트가 없어요.</Text>}
      {visible.map(({note,session})=><View key={note.id} style={s.card}>
        <Pressable accessibilityRole="button" onPress={()=>open(note.id)} style={s.cardBody}>
          {!!session.thumbnail && <Image source={{uri:session.thumbnail}} style={s.thumb}/>}
          <View style={{flex:1,gap:4}}><Text style={s.heading}>{note.title||session.title}</Text>
            <Text style={s.meta}>{new Date(note.saved).toLocaleDateString('ko-KR')} 저장</Text></View>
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
  const saved=useMemo(()=>{try{return restore(session.id);}catch{return null;}},[session]);
  if (!saved) return <View style={s.page}><Text>학습 기록을 읽지 못했어요.</Text><Button text="목록으로" press={close}/></View>;
  const {messages,analyses}=saved;
  const observations=verified(messages,analyses);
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
    <Text accessibilityRole="header" style={s.title}>{note.title || (first?.text.startsWith(session.title)?'오답노트':session.title)}</Text>
    <Button text="더보기" press={()=>Alert.alert('오답노트 관리',undefined,[{text:'취소',style:'cancel'},{text:'노트 삭제',style:'destructive',onPress:()=>remove(chat,note,close)}])}/>
    <Text style={s.heading}>원본 문제</Text>{!!first?.text && <Text selectable>{first.text}</Text>}
    {photo && <PhotoPreview photo={photo}/>}
    <Text style={s.heading}>과외 대화</Text>
    <Button text={all?'대화 접기':'전체 대화 보기'} press={()=>showAll(!all)}/>
    {all && messages.map(m=><Bubble key={m.id} m={m}/>)}
    <Text style={s.heading}>AI 학습 분석</Text>
    {cards.length===0 && <Text>아직 오답 원인을 판단할 풀이 근거가 부족해요.</Text>}
    {cards.map(card=><ConceptCard key={card.name} card={card} messages={messages}/>)}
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
    <Text style={s.heading}>유사 문제</Text>
    <Button text={busy?'처리 중…':'유사 문제 2개 풀기'} disabled={busy} press={openPractice}/>
    {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
  </ScrollView>;
}
const s=StyleSheet.create({
  page:{padding:20,gap:12},row:{flexDirection:'row',flexWrap:'wrap',gap:4},title:{fontSize:27,fontWeight:'800',color:color.ink},
  heading:{fontSize:17,fontWeight:'700',color:color.ink},meta:{fontSize:13,color:color.muted},link:{color:color.blue,fontWeight:'600'},
  button:{paddingHorizontal:10,paddingVertical:9,alignSelf:'flex-start',borderRadius:10},selected:{backgroundColor:color.pale},
  card:{borderColor:color.line,borderWidth:1,borderRadius:14,padding:12,gap:8},cardBody:{flexDirection:'row',gap:12},
  thumb:{width:64,height:64,borderRadius:8},input:{padding:12,backgroundColor:color.pale,borderRadius:10,color:color.ink},
});
