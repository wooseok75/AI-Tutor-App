import { useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { TutorAnswer } from '../components/TutorAnswer';
import { color } from '../components/ui';
import { useVoice } from '../features/voice/useVoice';
import { appendTranscript } from '../features/voice/session';
import type { ChatState } from '../features/useChat';
import type { Summary } from '../history/store';
import type { Note } from '../notebook/model';
import * as store from './store';
import { generate, grade } from './service';
import type { Grade, Problem } from './grading';
import { visibleResult } from './grading';
import { figureReference, readFigure } from './figure';
import { ProblemFigure } from './ProblemFigure';

function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[s.button,disabled && {opacity:0.45}]}><Text style={s.link}>{label}</Text></Pressable>;
}
type Props={chat:ChatState;note:Note;session:Summary;close():void;tutor(id:string,draft:string,mock:boolean):void};
export function Practice({chat,note,session,close,tutor}:Props) {
  const history=store.sets(note.id);
  const [selected,select]=useState(history[0]?.id??''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [,refresh]=useState(0),[archives,setArchives]=useState(false);
  const guard=useRef(false);
  const set=history.find(h=>h.id===selected), rows=set?store.items(set.id):[];
  const index=set?.position??0, item=rows[index];
  async function run(action:()=>Promise<void>){
    if(guard.current) return;
    guard.current=true;setBusy(true);setError('');
    try {await action();refresh(i=>i+1);}
    catch(e){setError(e instanceof Error && /[가-힣]/.test(e.message)?e.message:'저장 공간과 서버 연결을 확인한 뒤 다시 시도해 주세요.');}
    finally{guard.current=false;setBusy(false);}
  }
  const newPair=()=>run(async()=>{
    select(await generate(note,session,chat.offline,chat.failNext));setArchives(false);
  }).finally(()=>{if(chat.failNext) chat.setFailNext(false);});
  function move(pos:number){if(set) void run(async()=>{store.move(set.id,pos);});}
  return <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={s.page}>
    <Action label="‹ 학습 기록" onPress={close}/>
    {!set && <><Text style={s.title}>유사 문제 연습</Text><Text>{session.title}</Text>
      <Action label="유사 문제 2개 생성" disabled={busy} onPress={newPair}/></>}
    {set && item && <Question key={item.id} item={item} chat={chat} mock={set.mock} index={index} busy={busy}
      run={run} move={move} tutor={tutor} firstSubmitted={!!rows[0]?.submitted}/>}
    {set && index===2 && <>
      <Text style={s.title}>복습 결과</Text>
      <Results rows={rows}/>
      <Action label="첫 번째 문제 다시 보기" onPress={()=>move(0)}/>
    </>}
    {set && <Action label="새로운 유사 문제 생성" disabled={busy} onPress={newPair}/>}
    {history.length>1 && <Action label="저장된 문제 묶음" disabled={busy} onPress={()=>setArchives(!archives)}/>}
    {archives && history.map((h,i)=><Action key={h.id} label={`연습 ${history.length-i} · ${new Date(h.created).toLocaleDateString('ko-KR')}`}
      disabled={busy} onPress={()=>{select(h.id);setArchives(false);}}/>)}
    {busy && <Text accessibilityLiveRegion="polite">처리 중이에요…</Text>}
    {!!error && <Text accessibilityLiveRegion="polite">{error}</Text>}
  </ScrollView>;
}
function Results({rows}:{rows:store.Item[]}) {
  const results=rows.map(r=>{
    const attempt=store.attempts(r.id).find(a=>a.id===r.last_attempt);
    return {concept:(JSON.parse(r.problem) as Problem).concept,helped:attempt?.helped,
      status:attempt?(JSON.parse(attempt.grade) as Grade).status:'미제출'};
  });
  return <View style={s.panel}><Text>총 {rows.length}문제 · 정답 {results.filter(r=>r.status==='정답').length} · 오답 {results.filter(r=>r.status==='오답').length}</Text>
    {results.map((r,i)=><Text key={i}>{i+1}. {r.status} · {r.helped?'과외 도움 사용':'독립 풀이'} · {r.status==='정답'?'이번에 적용한 개념':'다시 볼 개념'} {r.concept}</Text>)}</View>;
}
type QuestionProps={item:store.Item;chat:ChatState;mock:number;index:number;busy:boolean;firstSubmitted:boolean;
  run:(fn:()=>Promise<void>)=>Promise<void>;move:(n:number)=>void;tutor:Props['tutor']};
function Question({item,chat,mock,index,busy,firstSubmitted,run,move,tutor}:QuestionProps){
  const p=JSON.parse(item.problem) as Problem;
  const figure=readFigure(p.figure,p.body);
  const [value,setValue]=useState(item.draft),draft=useRef(item.draft),[history,showHistory]=useState(false);
  const attempts=store.attempts(item.id),last=attempts.find(a=>a.id===item.last_attempt);
  const result=visibleResult(p,item.submitted && last?JSON.parse(last.grade) as Grade:null,chat.canSolve);
  const [draftError,setDraftError]=useState('');
  function edit(text:string){
    draft.current=text;setValue(text);
    try{store.draft(item.id,text);setDraftError('');}
    catch{setDraftError('초안을 기기에 저장하지 못했어요. 화면을 닫기 전에 저장 공간을 확인해 주세요.');}
  }
  const voice=useVoice(chat.offline||mock===1,chat.failNext,()=>chat.setFailNext(false),t=>edit(appendTranscript(draft.current,t).slice(0,3000)));
  const blocked=busy||voice.stage!=='idle';
  function ask(){
    const id=store.tutorSession(item,p.title);
    tutor(id,[p.body,...p.choices,'관련 개념: '+p.concept,'현재 상태: '+(result?.status??'풀이 중'),
      '내 답안: '+(value||'아직 없음'),'막힌 부분부터 도와주세요.'].join('\n').slice(0,3900),!!mock);
  }
  return <>
    <Text style={s.muted}>문제 {index+1} / 2 · {p.difficulty} · {p.kind}{mock?' · 모의 연습':''}</Text>
    <Text style={s.title}>{p.title}</Text><TutorAnswer text={p.body} streaming={false}/>
    {figure ? <ProblemFigure figure={figure}/> : (p.diagram_required || figureReference(p.body)) &&
      <Text style={s.muted}>이전에 저장된 그림을 표시할 수 없어요. 필요하면 새로운 유사 문제를 만들어 주세요.</Text>}
    {p.kind==='객관식'?p.choices.map(c=><Pressable key={c} accessibilityRole="radio" accessibilityLabel={c} accessibilityState={{checked:value===c}}
      disabled={!!result||blocked} style={[s.panel,c===value && s.selected]} onPress={()=>edit(c)}><View pointerEvents="none"><TutorAnswer text={c} streaming={false}/></View></Pressable>):
      <><TextInput accessibilityLabel="연습 답안" style={s.input} multiline editable={!result&&!busy} value={value}
        maxLength={3000} placeholder="답안 또는 풀이 과정을 입력하세요" onChangeText={edit}/>
        {Platform.OS!=='web' && !result && <Action label={voice.stage==='recording'?`녹음 종료 · ${voice.seconds}/30초`:'음성으로 답안 입력'}
          disabled={busy||(voice.stage!=='idle'&&voice.stage!=='recording')} onPress={voice.stage==='recording'?voice.stop:voice.start}/>}
        {voice.stage!=='idle' && <Action label="음성 입력 취소" onPress={voice.cancel}/>}
        {!!voice.notice && <Text>{voice.notice}</Text>}</>}
    {!!draftError && <Text accessibilityLiveRegion="polite">{draftError}</Text>}
    {!result?<Action label="답안 제출" disabled={blocked||!value.trim()} onPress={()=>run(async()=>{
      try{await grade({...item,draft:value},p,mock===1||chat.offline,chat.failNext,mock===2);}
      finally{if(chat.failNext)chat.setFailNext(false);}
    })}/>:<View style={s.panel}><Text style={s.title}>{result.status}</Text>
      <TutorAnswer text={result.feedback} streaming={false}/>
      {!!result.solution && <TutorAnswer text={result.solution} streaming={false}/>}
      <Action label="다시 풀기" onPress={()=>run(async()=>{store.retry(item.id);draft.current='';setValue('');setDraftError('');})}/></View>}
    <Action label="AI 선생님에게 질문하기" disabled={blocked} onPress={()=>run(async()=>ask())}/>
    {attempts.length>0 && <Action label="이전 제출 기록" onPress={()=>showHistory(!history)}/>}
    {history && attempts.map(a=><Text key={a.id}>{a.response} · {(JSON.parse(a.grade) as Grade).status} · {a.helped?'도움 사용':'독립 풀이'}</Text>)}
    {index>0 && <Action label="이전 문제" disabled={blocked} onPress={()=>move(index-1)}/>}
    <Action label={index===0?'다음 문제':firstSubmitted?'결과 보기':'첫 문제 마저 풀기'} disabled={blocked || (index===1 && !result)} onPress={()=>move(index===1&&!firstSubmitted?0:index+1)}/>
  </>;
}
const s=StyleSheet.create({page:{padding:20,gap:14},panel:{padding:14,gap:8,borderWidth:1,borderColor:color.line,borderRadius:12},
  title:{fontSize:22,fontWeight:'700',color:color.ink},muted:{color:color.muted},link:{color:color.blue,fontWeight:'600'},
  button:{padding:12,backgroundColor:color.pale,borderRadius:12},selected:{borderColor:color.blue,backgroundColor:color.pale},
  input:{padding:14,minHeight:72,borderRadius:12,borderWidth:1,borderColor:color.line,textAlignVertical:'top'}});
