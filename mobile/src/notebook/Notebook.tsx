import { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PhotoPreview } from '../components/PhotoPreview';
import { TutorAnswer } from '../components/TutorAnswer';
import { color } from '../components/ui';
import type { ChatState } from '../features/useChat';
import type { Message } from '../features/mockTutor';
import { restore, type Summary } from '../history/store';
import { analyzeNote } from './detail';
import { conceptCards, filterNotes, revision, states, verified, type WeakConcept, type Note, type Passage } from './model';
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
  return <View style={s.card}><Text style={s.meta}>{m.role==='user'?'나':'AI 튜터'} · #{m.id}
    {m.inputs?.includes('voice')?' · 음성 입력':''}{m.role==='tutor' && m.mode==='풀이'?' · 저장된 풀이':''}
    {m.status==='cancelled'?' · 생성 중단':m.status==='failed'?' · 생성 실패':''}</Text>
    {m.photo && <PhotoPreview photo={m.photo}/>}
    {m.missingPhoto && <Text>사진을 열 수 없어요.</Text>}
    {!!m.text && (m.role==='user'?<Text selectable>{m.text}</Text>:<TutorAnswer text={m.text} streaming={false}/>)}</View>;
}
export function Notebook({chat,id,open,close,resume,tutor}:{chat:ChatState;id:string|null;open(id:string):void;close():void;resume(id:string):void;tutor:TutorEntry}) {
  const [query,setQuery]=useState(''),[subject,setSubject]=useState(''),[state,setState]=useState('');
  const [stars,setStars]=useState(false),[sort,setSort]=useState('최근 저장순');
  const rows=chat.notes.flatMap(note=>{
    const session=chat.items.find(s=>s.id===note.session);
    return session?[{note,session}]:[];
  });
  const current=rows.find(r=>r.note.id===id);
  if (current) return <Detail key={current.note.id} {...current} chat={chat} close={close} resume={resume} tutor={tutor}/>;
  const visible=filterNotes(rows,query,subject,state,stars,sort);
  return <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={s.title}>오답노트 · {rows.length}</Text>
    {!rows.length ? <Text>AI 과외나 학습 기록에서 다시 보고 싶은 문제를 저장해 보세요.</Text> : <>
      <TextInput style={s.input} accessibilityLabel="오답노트 검색" placeholder="제목 또는 핵심 개념 검색" value={query} onChangeText={setQuery}/>
      <View style={s.row}>{['',...new Set(rows.map(r=>r.session.subject||'미분류'))].map(v=><Button key={v} text={v||'전체 과목'} selected={subject===v} press={()=>setSubject(v)}/>)}</View>
      <View style={s.row}>{['',...states].map(v=><Button key={v} text={v||'전체 상태'} selected={state===v} press={()=>setState(v)}/>)}</View>
      <View style={s.row}><Button text="★ 즐겨찾기" selected={stars} press={()=>setStars(!stars)}/>
        {['최근 저장순','최근 복습순','오래된 순'].map(v=><Button key={v} text={v} selected={sort===v} press={()=>setSort(v)}/>)}</View>
      {!visible.length && <Text>조건에 맞는 노트가 없어요.</Text>}
      {visible.map(({note,session})=><View key={note.id} style={s.card}>
        <Pressable accessibilityRole="button" onPress={()=>open(note.id)} style={s.cardBody}>
          {!!session.thumbnail && <Image source={{uri:session.thumbnail}} style={s.thumb}/>}
          <View style={{flex:1,gap:4}}><Text style={s.heading}>{note.favorite?'★ ':''}{note.title||session.title}</Text>
            <Text style={s.meta}>{[session.subject||'미분류',session.unit,note.state].filter(Boolean).join(' · ')}</Text>
            <Text>{session.reviewConcept?'복습 개념 · '+session.reviewConcept:'복습 개념 미정'}</Text>
            <Text style={s.meta}>{new Date(note.saved).toLocaleDateString('ko-KR')} 저장</Text></View>
        </Pressable><View style={s.row}><Button text={note.favorite?'★ 즐겨찾기 해제':'☆ 즐겨찾기'} press={()=>chat.manageNote(()=>store.star(note.id))}/>
          <Button text="노트 삭제" press={()=>remove(chat,note)}/></View>
      </View>)}
    </>}
  </ScrollView>;
}

function ConceptCard({card, messages}: {card: WeakConcept; messages: Message[]}) {
  const [showEvidence, setShowEvidence] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const { latest, lastDifficulty } = card;
  const example = lastDifficulty.evidence.at(-1)?.quote;
  const explanation = messages.find(m=>m.role==='tutor' && m.id===lastDifficulty.answer)?.text;
  const state = card.understood ? `이해 확인 · ${latest.data.state}` : latest.data.state;
  return <View style={s.card}>
    <Text accessibilityRole="header" style={s.heading}>{card.name}</Text>
    <Text style={s.meta}>{latest.data.confidence} · {state}</Text>
    <Text>오류 유형 · {[...card.errors].join(', ')}</Text>
    <Text>최근 어려움 · {lastDifficulty.data.error_type}{example ? ` (“${example}”)` : ''}</Text>
    {!!explanation && <TutorAnswer text={explanation} streaming={false}/>}
    {card.review.size > 0 && <Text>다시 볼 개념 · {[...card.review].join(', ')}</Text>}
    <Button text={`근거 대화 ${showEvidence ? '접기' : '보기'} · ${card.evidence.size}개`}
      selected={showEvidence} press={()=>setShowEvidence(!showEvidence)}/>
    {showEvidence && messages.filter(m=>m.role==='user' ? card.evidence.has(m.id) : card.evidence.has(m.id-1))
      .map(m=><Bubble key={m.id} m={m}/>)}
    <Button text={`분석 이력 ${showHistory ? '접기' : '보기'} · ${card.history.length}회`}
      selected={showHistory} press={()=>setShowHistory(!showHistory)}/>
    {showHistory && card.history.map(({answer,data,evidence})=><View key={answer}>
      <Text style={s.meta}>응답 #{answer} · {data.state} · {data.confidence}</Text>
      <Text>{data.error_type} · 근거 {[...new Set(evidence.map(e=>e.message_id))].map(id=>`#${id}`).join(', ')}</Text>
    </View>)}
  </View>;
}

function Detail({note,session,chat,close,resume,tutor}:{note:Note;session:Summary;chat:ChatState;close():void;resume(id:string):void;tutor:TutorEntry}) {
  const [title,setTitle]=useState(note.title||session.title),[memo,setMemo]=useState(note.memo);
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
    <Text accessibilityRole="header" style={s.title}>{note.title||session.title}</Text>
    <Text style={s.meta}>{[session.subject||'미분류',session.unit,session.solved?'해결 완료':'학습 중'].filter(Boolean).join(' · ')}</Text>
    <Button text={busy?'처리 중…':'유사 문제 2개 풀기'} disabled={busy} press={openPractice}/>
    {!!notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
    <Text style={s.heading}>원본 문제</Text>{!!first?.text && <Text selectable>{first.text}</Text>}
    {photo && <PhotoPreview photo={photo}/>}
    <Text style={s.heading}>나의 학습 분석</Text>
    {cards.length===0 && <Text>아직 오답 원인을 판단할 근거가 부족합니다. 추가 학습을 통해 어려운 개념을 확인할 수 있습니다.</Text>}
    {cards.map(card=><ConceptCard key={card.name} card={card} messages={messages}/>)}
    {cards.length===0 && observations.some(o=>o.data.understood.length>0) &&
      <Text>이해한 개념 · {unique(observations.flatMap(o=>o.data.understood))}</Text>}
    <Text style={s.heading}>핵심 개념과 학습 요약</Text>
    <Text>{unique(observations.flatMap(o=>o.data.core))||'확인된 핵심 개념이 아직 없어요.'}</Text>
    {note.detail && <Text style={s.meta}>{new Date(note.refreshed!).toLocaleString('ko-KR')} · 메시지 #{note.basis} 기준{fresh?'':' · 이후 대화 변경됨'}</Text>}
    {passages.map((p,i)=>{
      const m=messages.find(m=>m.id===p.id);
      return m && <View key={i} style={s.card}><Text style={s.meta}>{p.section} · 기존 대화 #{p.id}</Text>
        <TutorAnswer text={m.text.slice(p.start,p.end)} streaming={false}/></View>;
    })}
    <Button text={busy?'분석 중…':fresh?'최신 분석이 저장되어 있어요':note.detail?'분석 갱신':'AI 상세 분석'} press={analyze}
      disabled={busy||fresh||!latest||latest.status==='pending'}/>
    <Button text={all?'전체 대화 접기':`전체 과외 대화 보기 · ${messages.length}개 메시지`} press={()=>showAll(!all)}/>
    {all && messages.map(m=><Bubble key={m.id} m={m}/>)}
    <Text style={s.heading}>복습 관리</Text>
    <Text style={s.meta}>마지막 복습 · {note.reviewed?new Date(note.reviewed).toLocaleString('ko-KR'):'아직 없음'}</Text>
    <View style={s.row}>{states.map(v=><Button key={v} text={v} selected={v===note.state} press={()=>chat.manageNote(()=>store.review(note.id,v))}/>)}</View>
    <Button text={note.favorite?'★ 즐겨찾기 해제':'☆ 즐겨찾기 추가'} press={()=>chat.manageNote(()=>store.star(note.id))}/>
    <TextInput accessibilityLabel="노트 제목" maxLength={80} value={title} onChangeText={setTitle} style={s.input}/>
    <TextInput accessibilityLabel="복습 메모" placeholder="다음에 기억할 내용을 적어 보세요" multiline maxLength={4000} value={memo} onChangeText={setMemo} style={s.input}/>
    <Button text="제목·메모 저장" press={()=>chat.manageNote(()=>{store.editNote(note.id,title,memo);setNotice('제목과 메모를 저장했어요.');})}/>
    <Button text="오답노트에서 삭제" press={()=>remove(chat,note,close)}/>
  </ScrollView>;
}
const s=StyleSheet.create({
  page:{padding:20,gap:12},row:{flexDirection:'row',flexWrap:'wrap',gap:4},title:{fontSize:27,fontWeight:'800',color:color.ink},
  heading:{fontSize:17,fontWeight:'700',color:color.ink},meta:{fontSize:13,color:color.muted},link:{color:color.blue,fontWeight:'600'},
  button:{paddingHorizontal:10,paddingVertical:9,alignSelf:'flex-start',borderRadius:10},selected:{backgroundColor:color.pale},
  card:{borderColor:color.line,borderWidth:1,borderRadius:14,padding:12,gap:8},cardBody:{flexDirection:'row',gap:12},
  thumb:{width:64,height:64,borderRadius:8},input:{padding:12,backgroundColor:color.pale,borderRadius:10,color:color.ink},
});
