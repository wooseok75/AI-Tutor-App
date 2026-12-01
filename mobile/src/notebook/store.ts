import { db } from '../history/store';
import type { Note, Passage, ReviewState } from './model';

export function listNotes(includeArchived=false) {
  return db().getAllSync<Note>('SELECT * FROM wrong_notes WHERE archived=0 OR ? ORDER BY saved DESC',+includeArchived);
}
export function saveNote(session:string, question:number, state?:ReviewState) {
  const d=db();
  if (!Number.isInteger(question) || !d.getFirstSync("SELECT 1 FROM messages WHERE session=? AND id=? AND role='user'",session,question))
    throw new Error('저장할 질문을 확인해 주세요.');
  d.runSync(`INSERT INTO wrong_notes(session,question,saved,state) VALUES (?,?,?,?)
    ON CONFLICT(session,question) DO UPDATE SET archived=0,state=COALESCE(?,wrong_notes.state)`,
    session,question,Date.now(),state??'복습 중',state??null);
  return d.getFirstSync<{id:string}>('SELECT id FROM wrong_notes WHERE session=? AND question=?',session,question)!.id;
}
// 목록에서 숨기되 다시 저장하면 기존 연습 및 채점 기록을 그대로 연결한다.
export function deleteNote(id:string) { db().runSync('UPDATE wrong_notes SET archived=1 WHERE id=?',id); }
export function review(id:string,state:ReviewState) { db().runSync('UPDATE wrong_notes SET state=?,reviewed=? WHERE id=?',state,Date.now(),id); }
export function touch(id:string) { db().runSync('UPDATE wrong_notes SET reviewed=? WHERE id=?',Date.now(),id); }
export function star(id:string) { db().runSync('UPDATE wrong_notes SET favorite=1-favorite WHERE id=?',id); }
export function editNote(id:string,title:string,memo:string) { db().runSync('UPDATE wrong_notes SET title=?,memo=? WHERE id=?',title.trim().slice(0,80),memo.slice(0,4000),id); }
// 장시간 요청 도중 삭제·재등록된 노트에는 예전 결과를 쓰지 않는다.
export function cache(id:string,basis:number,revision:string,passages:Passage[]) {
  const now=Date.now();
  db().runSync(`UPDATE wrong_notes SET detail=?,basis=?,revision=?,generated=COALESCE(generated,?),refreshed=?
    WHERE id=? AND archived=0 AND (basis IS NULL OR basis<=? OR revision NOT LIKE 'q/%')`,
    JSON.stringify(passages),basis,revision,now,now,id,basis);
}
