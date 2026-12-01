import { Alert, Platform } from 'react-native';
import { fetch } from '../services/transport';
import { randomUUID } from 'expo-crypto';
import { restore, photoPixels, type Summary } from '../history/store';
import { conceptCards, noteContext, verified, type Note } from '../notebook/model';
import type { Grade, Problem } from './grading';
import { localGrade } from './grading';
import { figureReference, readFigure } from './figure';
import * as store from './store';
import examples from './examples.json';

const running=new Set<string>();
function failure(stage:string,hint:string,error?:unknown,status?:number){
  if(typeof __DEV__!=='undefined' && __DEV__)
    console.warn('[연습]',stage,status??'',error instanceof SyntaxError?'SyntaxError':error instanceof TypeError?'TypeError':'');
  return Error(hint);
}
function read<T>(stage:string,hint:string,operation:()=>T){
  try{return operation();}catch(e){throw failure(stage,hint,e);}
}
async function once<T>(key:string,action:()=>Promise<T>) {
  if(running.has(key)) throw Error('이미 처리 중이에요.');
  running.add(key);
  try{return await action();} finally{running.delete(key);}
}
async function call<T>(path:string,payload:unknown,mockOnly=false,requestId=randomUUID()):Promise<{data:T;mock:boolean}> {
  const base=process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/,'');
  if(!base) throw Error('서버 주소를 확인해 주세요.');
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),90000);
  try {
    const config=await fetch(base+'/chat/config',{signal:controller.signal});
    if(!config.ok) throw Error('서버 설정을 확인하지 못했어요.');
    const {paid}=await config.json();
    if(typeof paid!=='boolean') throw Error('서버 모드를 확인할 수 없어요.');
    if(mockOnly && paid) throw Error('서버 모의 문제예요. 무료 서버 모드나 기기 내 모의 모드에서 채점해 주세요.');
    if(paid){
      const message=path==='generate'?'저장한 질문·사진과 해당 학습 근거를 OpenAI에 보내 두 문제를 생성해요. 웹 체험에서 검산에 실패하면 남은 한도 안에서 한 번 더 생성할 수 있어요. 호출마다 비용이 발생해요.':
        '문제와 채점 기준, 작성한 답안을 OpenAI에 보내 채점해요. 비용이 발생해요.';
      const yes=Platform?.OS==='web' ? window.confirm('유료 연습 요청\n\n'+message) : await new Promise<boolean>(resolve=>Alert.alert('유료 연습 요청',message,
        [{text:'취소',onPress:()=>resolve(false)},{text:'동의하고 진행',onPress:()=>resolve(true)}],
        {cancelable:true,onDismiss:()=>resolve(false)}));
      if(!yes) throw Error('요청을 취소했어요.');
    }
    const r=await fetch(base+'/practice/'+path,{method:'POST',signal:controller.signal,
      headers:{'X-Practice-Request':requestId,'Content-Type':'application/json','X-Tutor-Approved':paid?'yes':'no'},body:JSON.stringify(payload)});
    if(!r.ok) {const message=(await r.json()).detail; throw failure(path,typeof message==='string'?message:'연습 요청에 실패했어요.',undefined,r.status);}
    return {data:await r.json(),mock:!paid};
  } catch(e){
    if(controller.signal.aborted) throw failure(path,'연습 요청 시간이 초과됐어요.',e);
    if(e instanceof SyntaxError) throw failure(path,'서버 응답 형식을 읽지 못했어요.',e);
    if(e instanceof TypeError) throw failure(path,'서버에 연결하지 못했어요. 네트워크와 서버 주소를 확인해 주세요.',e);
    throw e;
  } finally {clearTimeout(timer);}
}
// 기기 내 시연 자료는 외부 모델에 보내지 않는다.
export function generate(note:Note,session:Summary,offline:boolean,fail:boolean) {
  return once(note.id,async()=>{
    if(session.id!==note.session) throw Error('학습 기록을 다시 열어 주세요.');
    const requestId=randomUUID();
    try {
    const saved=read('학습 기록','원본 학습 기록을 읽지 못했어요.',()=>restore(note.session));
    const {messages,analyses}=noteContext(note,saved.messages,saved.analyses);
    const first=messages[0];
    const source=first;
    const original=messages;
    if(source?.missingPhoto) throw failure('원본 사진','저장된 문제 사진을 찾을 수 없어요.');
    if(!first || (!first.text.trim() && !first.photo)) throw failure('원본 문제','문제 내용이나 사진이 필요해요.');
    if (messages.some(m=>m.status==='pending')) throw Error('이 질문의 답변이 끝난 뒤 연습 문제를 만들어 주세요.');
    if (!first.photo && /^(?:(?:이거|이 문제|사진|모르겠|어떻게|도와|왜)[\s?!？]*|왜[\s?!？]*그래[요?!？]*)$/.test(first.text.trim()))
      throw Error('선택한 질문만으로 원본 문제를 특정하기 어려워요. 문제 내용이나 사진이 있는 질문을 저장해 주세요.');
    const previous=read('연습 기록','기존 연습 기록을 읽지 못했어요.',()=>store.previousBodies(note.id));
    const allowedIds=new Set(original.filter(m=>m.role==='user').map(m=>m.id));
    const observations=verified(saved.messages,analyses).map(a=>({...a,evidence:a.evidence.filter(e=>allowedIds.has(e.message_id))}))
      .filter(a=>a.evidence.length);
    const attempts=original.filter(m=>m.role==='user' && m.text.trim())
      .slice(-5).map(m=>({id:m.id,text:m.text.slice(0,350)}));
    const concepts=[...new Set(Object.values(analyses).flatMap(a=>a.core))].slice(0,16);
    const weaknesses=conceptCards(observations).filter(c=>!c.understood).slice(0,8).map(c=>({name:c.name,errors:[...c.errors],
      confidence:c.latest.data.confidence,state:c.latest.data.state,understood:c.understood,
      review:[...c.review].slice(0,6),evidence:[...c.evidence].slice(-3).map(([id,quote])=>({id,quote:quote.slice(0,350)}))}));
    const context={question:first.text.slice(0,4000),subject:analyses[first.id+1]?.subject??'',unit:analyses[first.id+1]?.unit??'',
      attempts,concepts,weaknesses,previous,figures:true};
    let mock=offline||messages.some(m=>m.offline)?1:0;
    let problems:Problem[];
    if(mock){
      if(fail) throw Error('모의 문제를 생성하지 못했어요.');
      const text=[first.text,...concepts,...weaknesses.map(c=>c.name)].join(' ');
      const topic=/좌표평면|삼각형.*좌표|직선.*기울기/.test(text)?'좌표평면':/통분|분수|\d\/\d/.test(text)?'통분':/분배|일차식/.test(text)?'분배법칙':'';
      const compact=(value:string)=>value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
      const original=compact(first.text);
      const pair=examples.find(pair=>pair[0].concept===topic && pair.every(p=>!previous.includes(p.body) &&
        !(original.length>=6 && compact(p.body).includes(original))));
      if(!pair) throw Error('이 원본에 사용할 새 모의 문제가 없어요. 분수, 분배법칙 또는 좌표평면 예시로 연습해 주세요.');
      problems=pair.map(p=>({...p,difficulty:'기본',id:randomUUID()} as Problem));
    } else {
      const image=source?.photo?read('사진 변환','원본 사진을 읽지 못했어요. 저장된 사진을 확인해 주세요.',()=>photoPixels(source.photo!)):null;
      const result=await call<{problems:Problem[]}>('generate',{...context,image},false,requestId);
      problems=result.data?.problems; mock=result.mock?2:0;
      if(!Array.isArray(problems) || problems.length!==2 || problems.some(p=>!p ||
        !['id','title','body','concept','answer','solution','rubric','explanation','unit_suffix'].every(k=>typeof p[k as keyof Problem]==='string') ||
        !['객관식','단답형','서술형'].includes(p.kind) || p.difficulty!=='기본' ||
        ![p.choices,p.aliases].every(list=>Array.isArray(list)&&list.every(v=>typeof v==='string'))))
        throw failure('응답 검증','문제 형식을 확인하지 못했어요. 다시 시도해 주세요.');
    }
    for (const problem of problems) {
      const figure=readFigure(problem.figure,problem.body);
      if (!figure && (problem.figure || problem.diagram_required ||
          [problem.body,problem.title,...problem.choices].some(figureReference))) {
        throw failure('도형 검증','문제의 그림과 조건을 확인하지 못했어요. 다시 시도해 주세요.');
      }
    }
    return read('SQLite 저장','생성된 문제를 저장하지 못했어요. 기기 저장 공간을 확인해 주세요.',
      ()=>store.saveSet(note.id,JSON.stringify({concepts,weaknesses:weaknesses.map(w=>w.name)}),problems,mock));
    } catch(error) {
      if(typeof __DEV__!=='undefined' && __DEV__) console.warn('[연습] generate failed',requestId);
      throw error;
    }
  });
}
export function grade(item:store.Item,problem:Problem,offline:boolean,fail:boolean,mockServer=false) {
  return once(item.id,async()=>{
    const response=item.draft.trim();
    if(!response) throw Error('답안을 입력해 주세요.');
    const prior=store.attempts(item.id).find(a=>a.response===response);
    let result:Grade|null=prior?JSON.parse(prior.grade):localGrade(problem,response);
    if(!result && !offline){
      result=(await call<Grade>('grade',{problem,response},mockServer)).data;
    } else if(!result){
      if(fail) throw Error('모의 채점에 실패했어요.');
      if(offline && problem.kind==='서술형' && response===problem.solution)
        result={status:'정답',feedback:'예시 풀이와 일치해요.'};
      else if(offline && problem.kind==='서술형' && response===problem.answer)
        result={status:'부분 정답',feedback:'결론을 적었어요. 풀이 근거도 설명해 보세요.'};
      else result={status:'판단 보류',feedback:'이 답은 풀이 과정과 조건을 함께 확인해야 해요.'};
    }
    if(!result || !['정답','부분 정답','오답','판단 보류'].includes(result.status) || typeof result.feedback!=='string')
      throw Error('채점 결과를 확인하지 못했어요. 답안은 그대로예요.');
    store.submit(item,response,result);
  });
}
