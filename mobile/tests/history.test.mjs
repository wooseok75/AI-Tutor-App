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
import { sessionContext } from '../src/history/context.ts';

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
  const bindings={'expo-sqlite':{openDatabaseSync},'expo-file-system':{File,Directory,Paths:{document:tmp}},
    './schema':schema,'../features/learning':learning};
  const require=createRequire(import.meta.url);
  const source=fs.readFileSync(new URL('../src/history/store.ts',import.meta.url),'utf8');
  const js=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
  function boot(){
    if(sql?.isOpen) sql.close();
    const api={};
    new Function('require','exports',js)(name=>bindings[name]??require(name),api);
    return api;
  }
  t.after(()=>{if(sql?.isOpen)sql.close();fs.rmSync(tmp,{recursive:true,force:true});});
  return {boot,dir:path.join(tmp,'learning-images'),sql:()=>sql};
}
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
