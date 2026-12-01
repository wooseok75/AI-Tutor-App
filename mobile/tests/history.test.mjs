import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ts from 'typescript';
import * as schema from '../src/history/schema.ts';
import * as learning from '../src/features/learning.ts';
import { sessionContext, withPreviousPhoto } from '../src/history/context.ts';
import { asPassages, filterNotes, mockPicks, revision, selectPacket, verified } from '../src/notebook/model.ts';
import * as noteModel from '../src/notebook/model.ts';
import * as grading from '../src/practice/grading.ts';
import * as figure from '../src/practice/figure.ts';
import { randomUUID } from 'node:crypto';
import { permittedMode, replyTo } from '../src/features/mockTutor.ts';
import * as mockTutor from '../src/features/mockTutor.ts';
import { confirmedQuestion } from '../src/features/question.ts';
import { appendTranscript, voiceSession } from '../src/features/voice/session.ts';
import { createPolicy } from '../src/features/parental/policy.ts';

// 네이티브 바인딩만 데스크톱 SQLite와 임시 디렉터리로 교체한다. 쿼리는 실제 저장소 모듈에서 실행한다.
function device(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'tutor-history-'));
  let sql;
  class File {
    constructor(dir,name) { this.uri=name ? path.join(dir.uri,name) : dir; this.name=path.basename(this.uri); }
    get exists(){return fs.existsSync(this.uri);}
    get size(){return fs.statSync(this.uri).size;}
    delete(){fs.unlinkSync(this.uri);}
    write(data){fs.writeFileSync(this.uri,Buffer.from(data,'base64'));}
    base64Sync(){return fs.readFileSync(this.uri).toString('base64');}
  }
  class Directory {
    constructor(dir,name){this.uri=path.join(dir,name);}
    get exists(){return fs.existsSync(this.uri);}
    create(){fs.mkdirSync(this.uri,{recursive:true});}
    list(){return fs.readdirSync(this.uri).map(n=>new File(this,n));}
  }
  function openDatabaseSync() {
    sql=new DatabaseSync(path.join(tmp,'learning.db'));
    return {execSync:q=>sql.exec(q),runSync:(q,...p)=>sql.prepare(q).run(...p),
      getFirstSync:(q,...p)=>sql.prepare(q).get(...p),getAllSync:(q,...p)=>sql.prepare(q).all(...p),
      closeSync:()=>sql.close(),withTransactionSync:fn=>{
        sql.exec('BEGIN');try{fn();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}
      }};
  }
  const bindings={'expo-sqlite':{openDatabaseSync},'./photoFiles':{File,Directory,Paths:{document:tmp},photoDisplayUri:uri=>uri},
    './schema':schema,'../features/learning':learning};
  const require=createRequire(import.meta.url);
  const source=fs.readFileSync(new URL('../src/history/store.ts',import.meta.url),'utf8');
  const js=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
  function moduleWith(repo,file,bindings={}) {
    const code=fs.readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
    const api={};
    new Function('require','exports',ts.transpile(code,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(
      name=>name==='../history/store'?repo:name==='./figure'?figure:bindings[name]??require(name),api);
    return api;
  }
  function boot(){
    if(sql?.isOpen) sql.close();
    const api={};
    new Function('require','exports',js)(name=>bindings[name]??require(name),api);
    return api;
  }
  t.after(()=>{if(sql?.isOpen)sql.close();fs.rmSync(tmp,{recursive:true,force:true});});
  return {boot,notebook:repo=>moduleWith(repo,'notebook/store.ts'),moduleWith,dir:path.join(tmp,'learning-images'),sql:()=>sql};
}
test('실패한 풀이 세션을 열고 재시도하면 화면 모드와 실제 전송 모드가 일치한다',async t=>{
  const d=device(t), repo=d.boot(), modes=[];
  for(const id of [1,3]){
    repo.beginTurn('s',{id,text:'사진 문제를 어떻게 풀지 모르겠어',inputs:['text']},'풀이',false);
    repo.saveReply('s',id+1,id===1?'옛 정답':'',id===1?'complete':'failed','풀이');
  }
  const state=[];let i=0;
  const react={
    useState(initial){const k=i++;if(!(k in state))state[k]=initial;
      return [state[k],v=>{state[k]=typeof v==='function'?v(state[k]):v;}];},
    useRef(initial){return this.useState({current:initial})[0];},useEffect(){},useCallback(fn){return fn;},
  };
  // 트랜스파일된 훅은 함수를 분리 호출한다.
  react.useRef=initial=>react.useState({current:initial})[0];
  const api=d.moduleWith(repo,'features/useChat.ts',{
    react,'react-native':{},'./mockTutor':mockTutor,'./photos':{},'expo-crypto':{randomUUID},
    './voice/session':{},'../services/demoRestore':{},'./question':{confirmedQuestion},'../notebook/store':d.notebook(repo),
    '../history/context':{sessionContext},'./learning':learning,'./renderSample':{},
    '../services/chat':{async streamChat(body){modes.push(body.mode);
      if(body.mode==='힌트')assert.ok(body.history.every(m=>m.content!=='옛 정답'));
      throw Error('모의 연결 중단');}},
  });
  const render=()=>{i=0;return api.useChat();};
  render().allowSolution(true);assert.ok(render().openSession('s'));
  assert.equal(render().mode,'힌트');await render().retry();
  render().setMode('풀이');await render().retry();
  render().allowSolution(false);await render().retry();
  assert.deepEqual(modes,['힌트','풀이','힌트']);
  assert.equal(repo.restore('s').messages.length,4);
});
test('사진과 수정한 음성 질문부터 재실행·잠금·오답노트·두 문제 복습까지 이어진다',async t=>{
  const d=device(t);
  let repo=d.boot(), raw=null;
  const policy=()=>createPolicy({read:async()=>raw,write:async value=>{raw=value;}},()=>new Uint8Array(16));
  await policy().apply('register','','123456');
  assert.equal(permittedMode('풀이',!(await policy().load()).locked),'풀이');
  await policy().apply('lock','123456','');
  let draft='사진 문제',released=false;
  const voice=voiceSession({prepare:async()=>true,capture:()=>({start:async()=>{},finish:async()=>'mock.m4a',
    dispose:async()=>{released=true;}}),transcribe:async()=>({text:'분수 더하기',provider:'device'}),
    result:r=>{draft=appendTranscript(draft,r.text);},stage:s=>{if(s==='recording')voice.stop();},error:assert.fail});
  await voice.run();assert.ok(released);
  assert.equal(repo.summaries().length,0);
  const photo={uri:'data:image/jpeg;base64,/9j/2Q==',width:1,height:1};
  const mode=permittedMode('풀이',!(await policy().load()).locked);
  for(const [i,text] of [draft.replace('분수 더하기','1/2+1/3은?'),'1/2+1/3=2/5'].entries()){
    const prior=i?sessionContext(repo.restore('A').messages,true):[];
    const {message,body}=confirmedQuestion(2*i+1,text,i?null:photo,!i,mode,prior);
    repo.beginTurn('A',message,mode,true);
    const answer=replyTo(body.question,false,mode,prior.map(m=>m.content),!!body.image);
    repo.saveReply('A',message.id+1,answer,'complete',mode);
    repo.saveAnalysis('A',message.id+1,learning.practiceAnalysis(sessionContext(repo.restore('A').messages,true)));
  }
  repo.markSolved('A',true);repo=d.boot();
  const saved=repo.restore('A'),notes=d.notebook(repo);
  assert.ok(saved.messages[0].photo);assert.deepEqual(saved.messages[0].inputs,['text','voice','image']);
  assert.equal(sessionContext(saved.messages,true).length,4);
  assert.equal(noteModel.conceptCards(verified(saved.messages,saved.analyses))[0].name,'통분');
  notes.saveNote('A',1);const note=notes.listNotes()[0];
  const detail=d.moduleWith(repo,'notebook/detail.ts',{'react-native':{},'../services/transport':{},'./model':noteModel,'./store':notes});
  await detail.analyzeNote(note,true,false);assert.ok(notes.listNotes()[0].detail);
  const store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':{randomUUID}});
  const examples=JSON.parse(fs.readFileSync(new URL('../src/practice/examples.json',import.meta.url),'utf8'));
  const service=d.moduleWith(repo,'practice/service.ts',{'react-native':{},'../services/transport':{},'expo-crypto':{randomUUID},
    '../notebook/model':noteModel,'./examples.json':examples,'./grading':grading,'./store':store});
  const pair=await service.generate(note,repo.summaries()[0],true,false);
  for(const item of store.items(pair)){
    const p=JSON.parse(item.problem);
    await service.grade({...item,draft:p.answer},p,true,false);
    const result=JSON.parse(store.attempts(item.id)[0].grade);
    assert.equal(result.status,'정답');assert.equal(grading.visibleResult(p,result,false).solution,'');
  }
  const help=store.tutorSession(store.items(pair)[1],'응용 과외');
  assert.deepEqual(sessionContext(repo.restore(help).messages,true),[]);
  notes.review(note.id,'복습 완료');repo=d.boot();
  assert.equal(d.notebook(repo).listNotes()[0].state,'복습 완료');
  assert.equal(d.sql().prepare('SELECT COUNT(*) n FROM practice_attempts').get().n,2);
  assert.equal((await policy().load()).locked,true);await policy().apply('unlock','123456','');
  assert.equal((await policy().load()).locked,false);
  assert.deepEqual(d.sql().prepare('PRAGMA foreign_key_check').all(),[]);
});
test('연습 생성, 재시작, 중복 채점, 도움과 복습 기록, 삭제를 SQLite에서 검증한다',async t=>{
  const d=device(t), examples=JSON.parse(fs.readFileSync(new URL('../src/practice/examples.json',import.meta.url),'utf8'));
  let repo=d.boot();
  const notes=d.notebook(repo);
  repo.beginTurn('original',{id:1,text:'1/2+1/3',inputs:['text']},'힌트',true);
  repo.saveReply('original',2,'분모를 맞춰 보세요.','complete','힌트');
  notes.saveNote('original',1);
  const note=notes.listNotes()[0], summary=repo.summaries()[0];
  // 기존 v2 설치의 노트와 대화가 있는 상태에서 다시 부팅한다.
  d.sql().exec('DROP TABLE practice_attempts; DROP TABLE practice_problems; DROP TABLE practice_sets; PRAGMA user_version=2');
  repo=d.boot();
  function modules(){
    const crypto={randomUUID}, store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':crypto});
    const service=d.moduleWith(repo,'practice/service.ts',{'react-native':{},'../services/transport':{fetch:()=>assert.fail('외부 요청')},
      'expo-crypto':crypto,'../notebook/model':noteModel,'./examples.json':examples,'./grading':grading,'./store':store});
    return {store,service};
  }
  let {store,service}=modules();
  await assert.rejects(service.generate(note,summary,true,true));
  assert.equal(store.sets(note.id).length,0);
  const set=await service.generate(note,summary,true,false);
  let [item]=store.items(set);
  const p=JSON.parse(item.problem);
  store.draft(item.id,'0.75');store.move(set,1);
  repo=d.boot();({store,service}=modules());
  assert.equal(store.sets(note.id)[0].position,1);
  [item]=store.items(set);
  assert.equal(item.draft,'0.75');
  await service.grade(item,p,true,false,true);
  await service.grade(item,p,true,false,true);
  assert.equal(store.attempts(item.id).length,1);
  assert.equal(JSON.parse(store.attempts(item.id)[0].grade).status,'정답');
  d.sql().exec('ALTER TABLE practice_problems DROP COLUMN last_attempt');
  repo=d.boot();({store,service}=modules());
  assert.equal(store.items(set)[0].last_attempt,store.attempts(item.id)[0].id);
  assert.deepEqual(d.sql().prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(d.sql().prepare('PRAGMA integrity_check').get().integrity_check,'ok');
  store.retry(item.id);
  const tutor=store.tutorSession(item,p.title);
  repo.beginTurn(tutor,{id:1,text:'연습 도움',inputs:['text']},'힌트',true);
  repo.saveReply(tutor,2,'도움','complete','힌트');
  assert.equal(store.items(set)[0].helped,1);
  assert.equal(repo.restore('original').messages[0].text,'1/2+1/3');
  const other=await service.generate(note,summary,true,false);
  assert.notEqual(store.items(other)[0].problem,item.problem);
  const essay=store.items(other)[1], ep=JSON.parse(essay.problem);
  await assert.rejects(service.grade({...essay,draft:'내 풀이'},ep,true,true,true));
  assert.deepEqual(store.attempts(essay.id),[]);
  await service.grade({...essay,draft:ep.answer},ep,true,false,true);
  assert.equal(JSON.parse(store.attempts(essay.id)[0].grade).status,'부분 정답');
  d.notebook(repo).deleteNote(note.id);
  assert.equal(d.notebook(repo).listNotes().length,0);
  d.notebook(repo).saveNote('original',1);
  assert.equal(d.notebook(repo).listNotes()[0].id,note.id);
  assert.equal(store.sets(note.id).length,2);
  assert.equal(store.attempts(item.id).length,1);
  assert.equal(repo.restore('original').messages.length,2);
});
test('객관식과 수식은 직접 채점하고 복잡한 조건이나 서술형은 보류한다',()=>{
  const base={answer:'1/2',aliases:[],kind:'단답형',form:'동치식',unit_suffix:''};
  for(const [a,b] of [['1/2','0.5'],['1/2','2/4'],['2(x+1)','2+2x'],['-0.5','-1/2'],['x^2','x*x']])
    assert.equal(grading.localGrade({...base,answer:a},b).status,'정답');
  assert.equal(grading.localGrade(base,'2/5').status,'오답');
  assert.equal(grading.localGrade({...base,kind:'객관식'},'1/3').status,'오답');
  for(const p of [{kind:'서술형'},{form:'조건 확인'},{unit_suffix:'m',answer:'0.5m'}])
    assert.equal(grading.localGrade({...base,...p},'0.5'),null);
  assert.equal(grading.localGrade(base,'1/(x-x)'),null);
  assert.equal(grading.localGrade({...base,answer:'$\\frac{3}{4}$'},'0.75').status,'정답');
  assert.equal(grading.localGrade({...base,answer:'$\\frac{3}{4}$'},'2/4').status,'오답');
  const p={...base,solution:'저장된 전체 풀이',concept:'통분'}, result={status:'오답',feedback:'모델 피드백'};
  assert.equal(grading.visibleResult(p,null,true),null);
  const locked=grading.visibleResult(p,result,false);
  assert.equal(locked.solution,'');assert.notEqual(locked.feedback,result.feedback);
  assert.equal(grading.visibleResult(p,result,true).solution,p.solution);
});
test('서버 모의 생성·채점의 중복과 손상된 응답은 저장하지 않는다',async t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  repo.beginTurn('S',{id:1,text:'분수',inputs:['text']},'힌트',false);
  repo.saveReply('S',2,'분모를 맞춰요','complete','힌트');notes.saveNote('S',1);
  const note=notes.listNotes()[0],summary=repo.summaries()[0],crypto={randomUUID};
  const store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':crypto});
  const pair=JSON.parse(fs.readFileSync(new URL('../src/practice/examples.json',import.meta.url),'utf8'))[1]
    .map(p=>({...p,id:randomUUID(),difficulty:'기본'}));
  let payload={problems:[{},{}]},requests=0;
  const fetch=async(url,options)=>{
    if(url.endsWith('/config'))return {ok:true,json:async()=>({paid:false})};
    requests++;assert.equal(options.headers['X-Tutor-Approved'],'no');
    return {ok:true,json:async()=>payload};
  };
  const key='EXPO_PUBLIC_API_BASE_URL',old=process.env[key];process.env[key]='http://test.invalid';
  t.after(()=>{if(old===undefined) delete process.env[key];else process.env[key]=old;});
  const api=d.moduleWith(repo,'practice/service.ts',{'react-native':{},'../services/transport':{fetch},'expo-crypto':crypto,
    '../notebook/model':noteModel,'./examples.json':[],'./grading':grading,'./store':store});
  await assert.rejects(api.generate(note,summary,false,false));assert.deepEqual(store.sets(note.id),[]);
  payload={problems:pair};
  const [ok,duplicate]=await Promise.allSettled([api.generate(note,summary,false,false),api.generate(note,summary,false,false)]);
  assert.equal(ok.status,'fulfilled');assert.equal(duplicate.status,'rejected');assert.equal(requests,2);
  const essay=store.items(ok.value)[1];store.draft(essay.id,'내 풀이');essay.draft='내 풀이';
  payload={status:'?',feedback:[]};await assert.rejects(api.grade(essay,pair[1],false,false,true));
  assert.deepEqual(store.attempts(essay.id),[]);assert.equal(store.items(ok.value)[1].draft,'내 풀이');
  payload={status:'판단 보류',feedback:'근거가 더 필요해요.'};await api.grade(essay,pair[1],false,false,true);
  assert.equal(store.attempts(essay.id).length,1);
});
test('같은 개념을 한 카드로 읽고 반복 발화·오류 유형·분석 이력을 보존한다',t=>{
  const d=device(t), repo=d.boot(), notes=d.notebook(repo);
  const fraction='1/2+1/3=2/5';
  const evidence=(message_id,quote)=>({message_id,quote});
  const difficulty={...learning.undecided(),suspected:['통분'],review:['통분'],
    confidence:'잠정적 판단',state:'복습 중',error_type:'기본 개념 이해 부족'};
  function turn(id,text,analysis) {
    repo.beginTurn('s',{id,text,inputs:['text']},'힌트',true);
    repo.saveReply('s',id+1,'과외 설명','complete','힌트');
    repo.saveAnalysis('s',id+1,analysis);
  }
  function cards() {
    const {messages,analyses}=repo.restore('s');
    return noteModel.conceptCards(verified(messages,analyses));
  }
  turn(1,fraction,{...difficulty,evidence:[evidence(1,fraction)]});
  notes.saveNote('s',1);
  turn(3,fraction,{...difficulty,suspected:[' 통분 '],confidence:'충분한 근거',
    evidence:[evidence(1,fraction),evidence(3,fraction)]});
  assert.equal(cards().length,1);
  const [fractionCard]=cards();
  assert.deepEqual([...fractionCard.evidence.keys()],[1,3]);
  assert.equal(fractionCard.latest.data.confidence,'충분한 근거');
  assert.deepEqual([...fractionCard.review],['통분']);
  turn(5,'다른 계산',{...difficulty,error_type:'계산 실수',evidence:[evidence(5,'다른 계산')]});
  turn(7,'이항 시도',{...difficulty,suspected:['이항'],review:['이항'],evidence:[evidence(7,'이항')]});
  assert.deepEqual(cards().map(c=>c.name),['통분','이항']);
  assert.equal(cards()[0].latest.answer,6);
  assert.deepEqual([...cards()[0].errors],['기본 개념 이해 부족','계산 실수']);
  turn(9,'분모를 6으로 맞췄어',{...learning.undecided(),understood:['통분'],solved:true,state:'해결',
    confidence:'충분한 근거',evidence:[evidence(9,'분모를 6으로')]});
  turn(11,'다시 질문',{...difficulty,evidence:[evidence(11,'없는 문구')]});
  const [updated,other]=cards();
  assert.equal(updated.understood,true);
  assert.equal(updated.latest.data.state,'해결');
  assert.deepEqual(updated.history.map(o=>o.answer),[2,4,6,10]);
  assert.deepEqual([...updated.evidence.keys()],[1,3,5,9]);
  assert.equal(other.understood,false);
  assert.equal(notes.listNotes().length,1);
  assert.equal(Object.keys(repo.restore('s').analyses).length,6);
});
test('5단계 DB 업그레이드, 노트 저장·복원과 두 종류의 삭제',t=>{
  const d=device(t);
  let repo=d.boot();
  repo.beginTurn('session',{id:1,text:'통분이 뭐야?',role:'user',inputs:['text']},'힌트',true);
  repo.saveReply('session',2,'분모를 같게 만들어요.','complete','힌트');
  d.sql().exec('DROP TABLE practice_attempts; DROP TABLE practice_problems; DROP TABLE practice_sets; DROP TABLE wrong_notes; PRAGMA user_version=1');
  repo=d.boot();
  let notes=d.notebook(repo);
  assert.equal(repo.summaries()[0].title,'통분이 뭐야?');
  assert.equal(d.sql().prepare('PRAGMA user_version').get().user_version,4);
  notes.saveNote('session',1);notes.saveNote('session',1);
  assert.equal(notes.listNotes().length,1);
  const {id}=notes.listNotes()[0];
  notes.review(id,'복습 완료');notes.star(id);notes.editNote(id,'내 제목','메모');
  const {messages,analyses}=repo.restore('session');
  assert.deepEqual(verified(messages,analyses),[]);
  const packet=selectPacket(messages,analyses);
  assert.deepEqual(packet.evidence,[]);
  const picks=mockPicks(packet);
  assert.ok(!picks.some(p=>p.section==='첫 어려움'));
  const excerpts=asPassages(picks,packet,messages);
  notes.cache(id,2,revision(messages),excerpts);
  assert.throws(()=>asPassages([{section:'풀이 과정',id:2,quote:'새로 만든 정답'}],packet,messages));
  repo=d.boot();notes=d.notebook(repo);
  const saved=notes.listNotes()[0];
  assert.equal(saved.memo,'메모');assert.equal(saved.title,'내 제목');
  assert.equal(saved.state,'복습 완료');assert.equal(saved.favorite,1);assert.ok(saved.reviewed);
  assert.deepEqual(JSON.parse(saved.detail),excerpts);
  assert.equal(saved.revision,revision(repo.restore('session').messages));
  assert.equal(repo.summaries()[0].solved,0);
  repo.beginTurn('session',{id:3,text:'다른 질문',inputs:['text']},'힌트',true);
  assert.notEqual(saved.revision,revision(repo.restore('session').messages));
  const rows=[{note:saved,session:{...repo.summaries()[0],concepts:'분수',subject:'수학'}}];
  for (const term of ['내 제목','분수']) assert.equal(filterNotes(rows,term,'수학','복습 완료',true,'최근 복습순').length,1);
  assert.equal(filterNotes(rows,'','과학','','','오래된 순').length,0);
  notes.deleteNote(id);assert.equal(repo.restore('session').messages.length,4);
  notes.saveNote('session',1); repo.removeSessions('session'); assert.deepEqual(notes.listNotes(),[]);
});
test('상세 분석 서비스는 중복 호출을 막고 실패 시 이전 결과를 보존한다', async t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  repo.beginTurn('s',{id:1,text:'1/2+1/3=2/5',inputs:['text']},'힌트',false);
  repo.saveReply('s',2,'통분부터 확인해요.','complete','힌트');
  const values=repo.restore('s').messages.map(m=>({id:m.id,role:m.role==='user'?'user':'assistant',content:m.text}));
  repo.saveAnalysis('s',2,learning.practiceAnalysis(values));
  notes.saveNote('s',1);
  const note=notes.listNotes()[0];
  let requests=0, fail=false;
  const fetch=async(url,options)=>{
    if(url.endsWith('/config'))return {ok:true,json:async()=>({paid:false})};
    requests++;
    const body=JSON.parse(options.body);
    assert.deepEqual(body.evidence,[1]);
    assert.equal(body.observations[0].error_type,'기본 개념 이해 부족');
    return {ok:!fail,json:async()=>({picks:mockPicks(body)})};
  };
  const api={};
  const js=ts.transpile(fs.readFileSync(new URL('../src/notebook/detail.ts',import.meta.url),'utf8'),
    {module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
  const deps={'react-native':{},'../services/transport':{fetch},'../history/store':repo,'./model':noteModel,'./store':notes};
  new Function('require','exports','process',js)(name=>deps[name],api,{env:{EXPO_PUBLIC_API_BASE_URL:'http://test.invalid'}});
  await Promise.all([api.analyzeNote(note,false,false),api.analyzeNote(note,false,false)]);
  const cached=notes.listNotes()[0];
  assert.ok(cached.detail);assert.equal(requests,1);
  await api.analyzeNote(note,false,false);assert.equal(requests,1);
  repo.beginTurn('s',{id:3,text:'다시 풀어 볼게요',inputs:['text']},'힌트',false);
  repo.saveReply('s',4,'해 보세요.','complete','힌트');fail=true;
  await api.analyzeNote(note,false,false);assert.equal(requests,1);
  assert.equal(notes.listNotes()[0].detail,cached.detail);
  assert.equal(notes.listNotes()[0].basis,2);
  notes.cache(note.id,2,'stale',JSON.parse(cached.detail));
  await assert.rejects(api.analyzeNote(note,false,false));
  assert.equal(notes.listNotes()[0].detail,cached.detail);
  await api.analyzeNote(note,true,false);assert.equal(requests,2);
  assert.equal(notes.listNotes()[0].basis,2);
});
test('재실행, 분석 근거, 공유 사진과 세션별 삭제, 중단 복구',t=>{
  const d=device(t);
  let repo=d.boot();
  const image={uri:'data:image/jpeg;base64,/9j/2Q==',width:1,height:1};
  const question={id:1,role:'user',text:'학생이 확인한 식',inputs:['text','voice','image'],photo:image};
  repo.beginTurn('a',question,'힌트',true);
  repo.saveReply('a',2,'**검산** $x^2$','complete','힌트');
  const analysis={...learning.undecided(),subject:'수학',unit:'함수',core:['미분'],evidence:[{message_id:1,quote:question.text}]};
  repo.saveAnalysis('a',2,analysis);
  repo.beginTurn('b',{...question,text:''},'풀이',false);
  assert.equal(fs.readdirSync(d.dir).length,1);
  assert.throws(()=>repo.beginTurn('a',question,'힌트',true));
  repo=d.boot();
  const saved=repo.restore('a');
  assert.equal(saved.messages.length,2);
  assert.deepEqual(saved.messages[0].inputs,question.inputs);
  assert.equal(repo.photoPixels(saved.messages[0].photo),'/9j/2Q==');
  assert.equal(saved.messages[1].text,'**검산** $x^2$');
  assert.deepEqual(saved.analyses[2],analysis);
  assert.equal(repo.restore('b').messages[1].status,'cancelled');
  repo.beginTurn('a',{id:3,role:'user',text:'추가 질문',inputs:['text']},'힌트',true);
  repo.saveReply('a',4,'일부','failed','힌트');
  repo.saveReply('a',4,'다시 답변','complete','힌트');
  assert.equal(repo.restore('a').messages.length,4);
  repo.rename('a','내 문제');repo.markSolved('a',true);
  const item=repo.summaries().find(i=>i.id==='a');
  assert.equal(item.title,'내 문제');assert.match(item.concepts,/미분/);assert.equal(item.solved,1);
  repo.removeSessions('b');
  assert.equal(fs.readdirSync(d.dir).length,1);
  repo.removeSessions();
  assert.deepEqual(repo.summaries(),[]);assert.deepEqual(fs.readdirSync(d.dir),[]);
});
test('사진 손상·누락 및 쓰기 오류에서도 기존 대화 보존',t=>{
  const d=device(t), repo=d.boot();
  repo.beginTurn('a',{id:1,text:'질문',inputs:['image'],photo:{uri:'data:image/jpeg;base64,YWJj',width:1,height:1}},'풀이',false);
  const photo=repo.restore('a').messages[0].photo;
  fs.writeFileSync(photo.uri,'xyz');assert.throws(()=>repo.photoPixels(photo));
  fs.unlinkSync(photo.uri);assert.equal(repo.restore('a').messages[0].missingPhoto,true);
  d.sql().exec('PRAGMA query_only=ON');
  assert.throws(()=>repo.beginTurn('b',{id:1,text:'두 번째',inputs:['text']},'힌트',false));
  assert.equal(repo.summaries().length,1);
});
test('첫 문제와 최근 다섯 쌍을 유지하고 다른 환경·미완료 답변은 제외',()=>{
  const pairs=Array.from({length:8},(_,i)=>[
    {id:2*i+1,role:'user',text:'조건 '+i,offline:false},
    {id:2*i+2,role:'tutor',text:'답변',status:'complete',offline:false}]).flat();
  const turns=sessionContext([...pairs,{id:17,role:'user',text:'모의',offline:true},{id:18,role:'tutor',status:'complete',text:'모의',offline:true}],false);
  assert.equal(turns.length,12);assert.equal(turns[0].id,1);assert.equal(turns.at(-1).id,16);
  assert.equal(sessionContext([{role:'user',offline:false,text:'질문'},{role:'tutor',status:'cancelled'}],false).length,0);
});

test('최초 이용 동의, 재실행, 철회, 조건부 분석을 전송 경계에서 검증한다',async t=>{
  const d=device(t), key='EXPO_PUBLIC_API_BASE_URL', before=process.env[key];
  process.env[key]='http://test.invalid';
  t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before;});
  let stored=null, agree=false, alerts=0, posts=0, suggest=false, coachPolicy;
  const bindings={'react-native':{Alert:{alert(title,msg,buttons){alerts++; buttons[agree?1:0].onPress();}}},
    'expo-secure-store':{getItem:()=>stored,setItem:(_,value)=>{stored=value;}}};
  function boot(){
    const consent=d.moduleWith(null,'services/tutorConsent.ts',bindings);
    const fetch=async(url,opts)=>{
      if(url.endsWith('/config')) return {ok:true,json:async()=>({paid:true,coachPolicy})};
      posts++;assert.equal(opts.headers['X-Tutor-Approved'],'yes');
      return new Response(JSON.stringify({type:'done',analysisSuggested:suggest})+'\n');
    };
    const chat=d.moduleWith(null,'services/chat.ts',{'./tutorConsent':consent,'./transport':{fetch},'../features/learning':learning});
    return {consent,chat,send:()=>chat.streamChat({question:'질문',mode:'힌트',history:[]},new AbortController().signal,()=>{},()=>{})};
  }
  let app=boot();
  await assert.rejects(app.send(), /최신 서버/);assert.equal(alerts,0);assert.equal(posts,0);
  coachPolicy="one-step-review-v1";
  await assert.rejects(app.send());assert.equal(posts,0);
  agree=true;assert.equal((await app.send()).analyze,false);
  app=boot();suggest=true;assert.equal((await app.send()).analyze,true);
  assert.equal(alerts,2);assert.equal(posts,2);
  app.consent.revokeTutorConsent();agree=false;
  await assert.rejects(app.chat.fetchAnalysis('s',[],true,new AbortController().signal));
  await assert.rejects(app.send());assert.equal(posts,2);assert.equal(alerts,3);
  stored='obsolete-consent';assert.equal(app.consent.tutorApproved(),false);
});

test('출제는 노트의 첫 문제와 그 사진만 사용하고 다른 문제 이후의 근거를 제외한다',async t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  function turn(id,text,photo){
    repo.beginTurn('A',{id,text,inputs:['text'],photo},'힌트',false);
    repo.saveReply('A',id+1,'답변','complete','힌트');
  }
  turn(1,'분수 1/2+1/3');turn(3,'분모를 맞췄어요.');
  turn(5,'다른 문제',{uri:'data:image/jpeg;base64,YWJj',width:1,height:1});
  turn(7,'화학 결합');
  notes.saveNote('A',1);const note=notes.listNotes()[0],summary=repo.summaries()[0];
  const store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':{randomUUID}});
  let sent;
  const fetch=async(url,opts)=>url.endsWith('/config')?{ok:true,json:async()=>({paid:false})}:
    (sent=JSON.parse(opts.body),{ok:false,status:422,json:async()=>({detail:'모의 검증 실패'})});
  const key='EXPO_PUBLIC_API_BASE_URL',old=process.env[key];process.env[key]='http://test.invalid';
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  const service=d.moduleWith(repo,'practice/service.ts',{'react-native':{},'../services/transport':{fetch},'expo-crypto':{randomUUID},
    '../notebook/model':noteModel,'./grading':grading,'./examples.json':[],'./store':store});
  await assert.rejects(service.generate(note,{...summary,id:'B'},false,false),/다시 열어/);
  await assert.rejects(service.generate(note,summary,false,false),/모의 검증 실패/);
  assert.equal(sent.image,null);assert.equal(sent.question,summary.title);
  assert.deepEqual(sent.attempts,[{id:1,text:'분수 1/2+1/3'}]);
  assert.deepEqual(store.sets(note.id),[]);
});

test('마지막 사진·음성 질문 재생성은 기존 답변을 보호하고 완료 때만 교체한다',async t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  repo.beginTurn('s',{id:1,text:'첫 문제',inputs:['text']},'풀이',false);
  repo.saveReply('s',2,'이전 전체 풀이','complete','풀이');
  const photo={uri:'data:image/jpeg;base64,YWJj',width:1,height:1};
  repo.beginTurn('s',{id:3,text:'수정한 음성 질문',inputs:['image','voice','text'],photo},'힌트',false);
  repo.saveReply('s',4,'기존 답변','complete','힌트');
  repo.saveAnalysis('s',4,{...learning.undecided(),review:['예전 개념']});
  notes.saveNote('s',3);notes.cache(notes.listNotes()[0].id,4,'4/2',[]);
  let calls=0,finish,fail=false;
  async function streamChat(body,signal,delta){
    calls++;assert.equal(body.mode,'힌트');assert.equal(body.image,'YWJj');
    assert.equal(body.question,'수정한 음성 질문');
    assert.equal(body.history[0].content,'첫 문제');
    assert.ok(body.history.every(m=>m.content!=='이전 전체 풀이'));
    delta('새 답변');await new Promise(r=>{finish=r;});
    if(fail||signal.aborted)throw Error('모의 중단');
    return {analyze:false,paid:false};
  }
  const state=[];let i=0;
  const react={
    useState(initial){const k=i++;if(!(k in state))state[k]=initial;
      return [state[k],v=>{state[k]=typeof v==='function'?v(state[k]):v;}];},
    useRef(initial){return this.useState({current:initial})[0];},useEffect(){},useCallback(fn){return fn;},
  };
  // 트랜스파일된 훅은 함수를 분리 호출한다.
  react.useRef=initial=>react.useState({current:initial})[0];
  const api=d.moduleWith(repo,'features/useChat.ts',{
    react,'react-native':{},'./mockTutor':mockTutor,'./photos':{},'expo-crypto':{randomUUID},
    './voice/session':{},'../services/demoRestore':{},'./question':{confirmedQuestion},'../notebook/store':d.notebook(repo),
    '../history/context':{sessionContext},'./learning':learning,'./renderSample':{},
    '../services/chat':{streamChat},
  });
  const render=()=>{i=0;return api.useChat();};

  render().openSession('s');render().allowSolution(false);
  const first=render().regenerate();await render().regenerate();assert.equal(calls,1);
  assert.equal(repo.restore('s').messages.at(-1).text,'기존 답변');
  render().cancel();finish();await first;
  assert.deepEqual(repo.restore('s').analyses[4].review,['예전 개념']);
  fail=true;const second=render().regenerate();finish();await second;
  assert.equal(repo.restore('s').messages.at(-1).text,'기존 답변');
  fail=false;const retry=render().retry();finish();await retry;
  const saved=d.boot().restore('s');
  assert.deepEqual(saved.messages.map(m=>m.id),[1,2,3,4]);
  assert.equal(saved.messages[3].text,'새 답변');assert.deepEqual(saved.analyses[4].review,[]);
  assert.equal(d.notebook(repo).listNotes()[0].detail,null);
  assert.deepEqual(d.sql().prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal(d.sql().prepare('PRAGMA integrity_check').get().integrity_check,'ok');
});

test('웹 후속 질문에는 같은 실제 세션에서 가장 최근 사진 한 장과 학생·튜터 문맥이 남는다', () => {
  const photo = {uri:'fixture', width:1, height:1};
  const messages = [
    {id:1, role:'user', text:'문제 사진', offline:false, photo},
    {id:2, role:'tutor', text:'어떤 길이를 구해야 할까요?', status:'complete'},
    {id:3, role:'user', text:'EF의 길이요.', offline:false},
    {id:4, role:'tutor', text:'EF를 포함하는 삼각형을 찾아 보세요.', status:'complete'},
    {id:5, role:'user', text:'모의 자료', offline:true, photo},
  ];
  const context = sessionContext(messages,false,undefined,'힌트');
  const turns = withPreviousPhoto(context,messages,6,()=>'encoded-photo');
  assert.deepEqual(turns.map(t=>[t.id,t.content,t.image]), [
    [1,'문제 사진','encoded-photo'], [2,'어떤 길이를 구해야 할까요?',undefined],
    [3,'EF의 길이요.',undefined], [4,'EF를 포함하는 삼각형을 찾아 보세요.',undefined],
  ]);
});

test('잘린 이미지 턴을 복원할 때 다른 문제와 그림 이전 답변은 제외한다',()=>{
  const photo={uri:'fixture',width:20,height:20};
  const messages=[
    {id:1,role:'user',offline:false,text:'다른 문제'},{id:2,role:'tutor',status:'complete',text:'다른 답변'},
    {id:3,role:'user',offline:false,text:'삼각형 사진',photo},{id:4,role:'tutor',status:'complete',text:'A와 C의 기울기를 볼까요?'},
    ...Array.from({length:6},(_,i)=>[
      {id:5+2*i,role:'user',offline:false,text:'다음 질문'},
      {id:6+2*i,role:'tutor',status:'complete',text:'다음 힌트'},
    ]).flat(),
  ];
  const turns=withPreviousPhoto(sessionContext(messages,false),messages,17,()=> 'image','힌트');
  assert.deepEqual(turns.map(t=>t.id),[3,4,7,8,9,10,11,12,13,14,15,16]);
  assert.equal(turns[0].image,'image');
  assert.equal(turns[1].content,'A와 C의 기울기를 볼까요?');
});

test('연습 도형은 본문 좌표와 일치하고 SVG 투영에서 두 축의 축척이 같다',()=>{
  const rows=JSON.parse(fs.readFileSync(new URL('../src/practice/examples.json',import.meta.url),'utf8')).at(-1);
  assert.equal(figure.figureReference('아래 그림과 같이'),true);
  assert.equal(figure.figureReference('좌표평면에서 점 A의 위치를 확인하세요.'),false);
  assert.equal(figure.readFigure(undefined,rows[0].body),null);
  for(const row of rows) {
    const shape=figure.readFigure(row.figure,row.body);
    assert.ok(shape);
    const {scale,project}=figure.figureLayout(shape);
    const a=project({x:0,y:0}),b=project({x:1,y:1});
    assert.ok(Math.abs(b.x-a.x-scale)<1e-8);
    assert.ok(Math.abs(a.y-b.y-scale)<1e-8);
    assert.equal(grading.localGrade(row,row.answer).status,'정답');
    assert.equal(figure.readFigure(row.figure,row.body.replace('점 A(', '점 X(')),null);
  }
});


test('한 대화의 여러 질문을 각각 저장하고 중복 저장·검색·사진·삭제를 분리한다',t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  for(const [id,text,bytes] of [[1,'분수 1/2+1/3','YWJj'],[3,'영어 문장 분석','ZGVm']]){
    repo.beginTurn('multi',{id,text,inputs:['text','image'],photo:{uri:'data:image/jpeg;base64,'+bytes,width:1,height:1}},'힌트',false);
    repo.saveReply('multi',id+1,'답변 '+id,'complete','힌트');
    repo.saveAnalysis('multi',id+1,{...learning.undecided(),subject:id===1?'수학':'영어',core:[id===1?'통분':'문장 구조']});
    notes.saveNote('multi',id);notes.saveNote('multi',id);
  }
  assert.equal(notes.listNotes().length,2);
  assert.throws(()=>notes.saveNote('multi',2));assert.throws(()=>notes.saveNote('multi',99));
  assert.equal(repo.summaries().length,1);assert.equal(repo.summaries()[0].noteCount,2);
  const second=notes.listNotes().find(n=>n.question===3),saved=repo.restore('multi');
  const scoped=noteModel.noteContext(second,saved.messages,saved.analyses);
  assert.deepEqual(scoped.messages.map(m=>m.id),[3,4]);assert.deepEqual(Object.keys(scoped.analyses),['4']);
  const summary=noteModel.noteSummary(second,repo.summaries()[0],saved.messages,saved.analyses);
  assert.equal(summary.title,'영어 문장 분석');assert.equal(summary.subject,'영어');
  assert.equal(repo.photoPixels(scoped.messages[0].photo),'ZGVm');assert.equal(summary.thumbnail,scoped.messages[0].photo.uri);
  assert.equal(filterNotes([{note:second,session:summary}],'문장 구조','','',false,'최근 저장순').length,1);
  assert.equal(filterNotes([{note:second,session:summary}],'통분','','',false,'최근 저장순').length,0);
  notes.deleteNote(second.id);assert.equal(repo.restore('multi').messages.length,4);assert.equal(repo.summaries()[0].noteCount,1);
  repo.removeSessions('multi');assert.deepEqual(notes.listNotes(),[]);
});

test('문제별 학습 상태, 원본에 연결된 풀이 근거, 수동 제목을 재접속 후 복원한다',t=>{
  const d=device(t);let repo=d.boot(),notes=d.notebook(repo);
  const photo={uri:'data:image/jpeg;base64,YWJj',width:1,height:1};
  for (const [id,text] of [[1,''],[3,'1/2+1/3=2/5'],[5,'다른 원본 문제']]) {
    repo.beginTurn('study',{id,text,inputs:id===1?['image']:['text'],photo:id===1?photo:undefined},'힌트',false);
    repo.saveReply('study',id+1,'한 단계씩 봐요.','complete','힌트');
  }
  repo.saveAnalysis('study',2,{...learning.undecided(),study_title:'분수의 덧셈과 통분'});
  repo.saveAnalysis('study',4,{...learning.undecided(),problem_message_id:1,suspected:['통분'],cause:'분모를 따로 더했어요.',
    confidence:'잠정적 판단',error_type:'기본 개념 이해 부족',evidence:[{message_id:3,quote:'1/2+1/3=2/5'}]});
  const first=notes.saveNote('study',1,'복습 전');
  assert.equal(notes.saveNote('study',1,'복습 중'),first);
  const second=notes.saveNote('study',5,'복습 완료');
  repo=d.boot();notes=d.notebook(repo);
  const note=notes.listNotes().find(n=>n.id===first),other=notes.listNotes().find(n=>n.id===second);
  assert.equal(noteModel.studyLabel(note.state),'학습 중');
  assert.equal(noteModel.studyLabel(other.state),'학습 완료');
  const {messages,analyses}=repo.restore('study');
  const scoped=noteModel.noteContext(note,messages,analyses);
  assert.deepEqual(scoped.messages.map(m=>m.id),[1,2,3,4]);
  assert.deepEqual(noteModel.noteContext(other,messages,analyses).messages.map(m=>m.id),[5,6]);
  assert.equal(repo.photoPixels(scoped.messages[0].photo),'YWJj');
  const [card]=noteModel.conceptCards(verified(messages,scoped.analyses));
  assert.equal(card.lastDifficulty.data.cause,'분모를 따로 더했어요.');
  assert.match(noteModel.conceptLesson(card),/공배수/);
  const summary=repo.summaries()[0], inferred=noteModel.noteSummary(note,summary,messages,analyses);
  assert.equal(noteModel.questionTitle(note,summary.title,messages[0],true,inferred.title),'분수의 덧셈과 통분');
  notes.editNote(note.id,'내가 정한 제목','');
  assert.equal(noteModel.questionTitle(notes.listNotes().find(n=>n.id===first),summary.title,messages[0],true,'새 자동 제목'),
    '내가 정한 제목');
  assert.equal(learning.studyTitle('x = 4'),'');
});

test('개념 설명을 같은 질문에 보강해도 진단·근거를 보존하고 없는 답변에는 저장하지 않는다',t=>{
  const d=device(t);let repo=d.boot();
  repo.beginTurn('concept',{id:1,text:'분수를 더했어요.',inputs:['text']},'힌트',false);
  repo.saveReply('concept',2,'통분부터 확인해요.','complete','힌트');
  const draft={...learning.undecided(),confidence:'잠정적 판단',suspected:['통분'],
    evidence:[{message_id:1,quote:'분수를 더했어요.'}],error_type:'기본 개념 이해 부족'};
  assert.ok(repo.saveAnalysis('concept',2,draft));
  const lesson={...learning.undecided(),core:['통분'],concept_review:'공배수로 분모를 맞춰요.'};
  assert.ok(repo.saveAnalysis('concept',2,lesson,true));
  assert.equal(repo.saveAnalysis('concept',1,lesson,true),false);
  assert.equal(repo.saveAnalysis('missing',2,lesson,true),false);
  repo=d.boot();
  const {analyses}=repo.restore('concept');
  assert.deepEqual(analyses[2].evidence,draft.evidence);
  assert.deepEqual(analyses[2].suspected,['통분']);
  assert.equal(noteModel.coreLessons(analyses).get('통분'),lesson.concept_review);
});

test('v3 노트와 메모·즐겨찾기·연습·제출 기록을 질문별 v4로 손실 없이 이전한다',t=>{
  const d=device(t);let repo=d.boot();
  for(const id of [1,3]){
    repo.beginTurn('legacy',{id,text:'문제 '+id,inputs:['text']},'힌트',true);
    repo.saveReply('legacy',id+1,'설명','complete','힌트');
  }
  const sql=d.sql();sql.exec('PRAGMA foreign_keys=OFF; DROP TABLE wrong_notes;');
  sql.exec(schema.schemaV2);
  sql.exec("INSERT INTO wrong_notes(id,session,title,saved,memo,state,favorite,detail,revision) VALUES ('legacy-note','legacy','내 제목',100,'메모','복습 중',1,'[]','4/2'); PRAGMA user_version=3; PRAGMA foreign_keys=ON;");
  const store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':{randomUUID}});
  const examples=JSON.parse(fs.readFileSync(new URL('../src/practice/examples.json',import.meta.url),'utf8'))[0].map(p=>({...p,id:randomUUID()}));
  const set=store.saveSet('legacy-note','기존 근거',examples,1),[item]=store.items(set);
  store.submit(item,'내 답',{status:'오답',feedback:'다시 확인'});
  repo=d.boot();const notes=d.notebook(repo),[note]=notes.listNotes();
  assert.equal(note.id,'legacy-note');assert.equal(note.question,1);assert.equal(note.memo,'메모');assert.equal(note.title,'내 제목');
  assert.equal(note.state,'복습 중');assert.equal(note.favorite,1);assert.equal(note.detail,'[]');
  assert.equal(note.revision,'4/2');
  assert.equal(d.sql().prepare('SELECT COUNT(*) n FROM practice_sets').get().n,1);
  assert.equal(d.sql().prepare('SELECT COUNT(*) n FROM practice_problems').get().n,2);
  assert.equal(d.sql().prepare('SELECT COUNT(*) n FROM practice_attempts').get().n,1);
  assert.equal(d.sql().prepare('PRAGMA foreign_keys').get().foreign_keys,1);
  assert.deepEqual(d.sql().prepare('PRAGMA foreign_key_check').all(),[]);
  notes.saveNote('legacy',3);assert.equal(notes.listNotes().length,2);
  notes.deleteNote(note.id);
  assert.equal(notes.listNotes().length,1);assert.equal(repo.restore('legacy').messages.length,4);
  assert.equal(d.sql().prepare('SELECT COUNT(*) n FROM practice_attempts').get().n,1);
  notes.saveNote('legacy',1);
  assert.equal(notes.listNotes().find(n=>n.question===1).id,'legacy-note');
  d.sql().exec('ALTER TABLE wrong_notes DROP COLUMN archived');
  repo=d.boot();
  assert.equal(d.notebook(repo).listNotes().find(n=>n.question===1).id,'legacy-note');
  assert.equal(d.sql().prepare('SELECT COUNT(*) n FROM practice_attempts').get().n,1);
});

test('두 번째 저장 문제 출제에 첫 문제의 텍스트·사진·분석·모의 여부가 섞이지 않는다',async t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  for(const [id,text,bytes,offline] of [[1,'분수 1/2+1/3','YWJj',true],[3,'영어 문장 Birds fly.','ZGVm',false]]){
    repo.beginTurn('mixed',{id,text,inputs:['text','image'],photo:{uri:'data:image/jpeg;base64,'+bytes,width:1,height:1}},'힌트',offline);
    repo.saveReply('mixed',id+1,'답변','complete','힌트');
    repo.saveAnalysis('mixed',id+1,{...learning.undecided(),subject:id===1?'수학':'영어',core:[id===1?'통분':'주어와 동사']});
  }
  notes.saveNote('mixed',3);const note=notes.listNotes()[0];
  const store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':{randomUUID}});
  let payload;
  const fetch=async(url,options)=>url.endsWith('/config')?{ok:true,json:async()=>({paid:false})}:
    (payload=JSON.parse(options.body),{ok:false,status:422,json:async()=>({detail:'전송 내용 검증 완료'})});
  const key='EXPO_PUBLIC_API_BASE_URL',old=process.env[key];process.env[key]='http://test.invalid';
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  const service=d.moduleWith(repo,'practice/service.ts',{'react-native':{},'../services/transport':{fetch},'expo-crypto':{randomUUID},
    '../notebook/model':noteModel,'./grading':grading,'./examples.json':[],'./store':store});
  await assert.rejects(service.generate(note,repo.summaries()[0],false,false),/전송 내용 검증 완료/);
  assert.equal(payload.question,'영어 문장 Birds fly.');assert.equal(payload.image,'ZGVm');
  assert.ok(!JSON.stringify(payload).includes('통분'));assert.ok(!JSON.stringify(payload).includes('YWJj'));
});

test('웹 유료 연습 생성 확인을 취소하면 출제 요청과 저장을 수행하지 않는다',async t=>{
  const d=device(t),repo=d.boot(),notes=d.notebook(repo);
  repo.beginTurn('paid',{id:1,text:'분수 1/2+1/3',inputs:['text']},'힌트',false);
  repo.saveReply('paid',2,'통분해요.','complete','힌트');notes.saveNote('paid',1);
  const [note]=notes.listNotes(),store=d.moduleWith(repo,'practice/store.ts',{'expo-crypto':{randomUUID}});
  const before=globalThis.window,old=process.env.EXPO_PUBLIC_API_BASE_URL;let confirms=0,posts=0;
  globalThis.window={confirm:()=>{confirms++;return false;}};process.env.EXPO_PUBLIC_API_BASE_URL='http://test.invalid';
  t.after(()=>{if(before===undefined)delete globalThis.window;else globalThis.window=before;
    if(old===undefined)delete process.env.EXPO_PUBLIC_API_BASE_URL;else process.env.EXPO_PUBLIC_API_BASE_URL=old;});
  const service=d.moduleWith(repo,'practice/service.ts',{'react-native':{Platform:{OS:'web'}},
    '../services/transport':{fetch:async url=>{if(url.endsWith('/config'))return {ok:true,json:async()=>({paid:true})};posts++;throw Error('출제되면 안 됨');}},
    'expo-crypto':{randomUUID},'../notebook/model':noteModel,'./grading':grading,'./examples.json':[],'./store':store});
  await assert.rejects(service.generate(note,repo.summaries()[0],false,false),/취소/);
  assert.equal(confirms,1);assert.equal(posts,0);assert.equal(store.sets(note.id).length,0);
});
