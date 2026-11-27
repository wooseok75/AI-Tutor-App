import { randomUUID } from 'expo-crypto';
import { db } from '../history/store';
import type { Grade, Problem } from './grading';

export type SetRow={id:string; note:string; created:number; position:number; mock:number};
export type Item={id:string; problem:string; draft:string; submitted:number; last_attempt:number|null; helped:number; tutor:string|null};
export type Attempt={id:number; response:string; grade:string; helped:number; created:number};
export function sets(note:string) {
  return db().getAllSync<SetRow>('SELECT * FROM practice_sets WHERE note=? ORDER BY created DESC,rowid DESC',note);
}
export function items(set:string) {
  return db().getAllSync<Item>('SELECT * FROM practice_problems WHERE parent=? ORDER BY position',set);
}
export function attempts(id:string) {
  return db().getAllSync<Attempt>('SELECT * FROM practice_attempts WHERE problem=? ORDER BY id DESC',id);
}
export function previousBodies(note:string) {
  return db().getAllSync<{body:string}>(`SELECT json_extract(p.problem,'$.body') body FROM practice_problems p
    JOIN practice_sets s ON p.parent=s.id WHERE s.note=? ORDER BY s.created DESC LIMIT 32`,note).map(p=>p.body);
}
// 두 문제 중 하나라도 저장하지 못하면 묶음 전체를 되돌린다.
export function saveSet(note:string,basis:string,problems:Problem[],mock:number) {
  if(problems.length!==2) throw Error('문제 수를 확인해 주세요.');
  const id=randomUUID(), d=db();
  d.withTransactionSync(()=>{
    d.runSync('INSERT INTO practice_sets(id,note,created,basis,mock) VALUES(?,?,?,?,?)',id,note,Date.now(),basis,+mock);
    problems.forEach((p,i)=>d.runSync('INSERT INTO practice_problems(id,parent,position,problem) VALUES(?,?,?,?)',
      p.id,id,i,JSON.stringify(p)));
  });
  return id;
}
export function move(set:string,pos:number){ db().runSync('UPDATE practice_sets SET position=? WHERE id=?',pos,set); }
export function draft(id:string,value:string){ db().runSync('UPDATE practice_problems SET draft=? WHERE id=?',value,id); }
export function retry(id:string){ db().runSync("UPDATE practice_problems SET submitted=0,draft='' WHERE id=?",id); }
export function submit(item:Item,response:string,grade:Grade) {
  const d=db();
  d.withTransactionSync(()=>{
    d.runSync('INSERT OR IGNORE INTO practice_attempts(problem,response,grade,created,helped,tutor) VALUES(?,?,?,?,?,?)',
      item.id,response,JSON.stringify(grade),Date.now(),item.helped,item.tutor);
    d.runSync(`UPDATE practice_problems SET draft=?,submitted=1,last_attempt=(
      SELECT id FROM practice_attempts WHERE problem=? AND response=? AND helped=?) WHERE id=?`,
      response,item.id,response,item.helped,item.id);
  });
}
export function tutorSession(item:Item,title:string) {
  if(item.tutor) return item.tutor;
  const d=db(), id=randomUUID(), now=Date.now();
  d.withTransactionSync(()=>{
    d.runSync('INSERT INTO learning_sessions(id,title,started,updated) VALUES(?,?,?,?)',id,title.slice(0,48),now,now);
    d.runSync('UPDATE practice_problems SET tutor=? WHERE id=?',id,item.id);
  });
  return id;
}
