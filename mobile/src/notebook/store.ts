import { db } from '../history/store';
import type { Note, Passage, ReviewState } from './model';

export function listNotes() { return db().getAllSync<Note>('SELECT * FROM wrong_notes ORDER BY saved DESC'); }
export function saveNote(session:string) {
  db().runSync('INSERT INTO wrong_notes(session,saved) VALUES (?,?) ON CONFLICT(session) DO NOTHING',session,Date.now());
}
export function deleteNote(id:string) { db().runSync('DELETE FROM wrong_notes WHERE id=?',id); }
export function review(id:string,state:ReviewState) { db().runSync('UPDATE wrong_notes SET state=?,reviewed=? WHERE id=?',state,Date.now(),id); }
export function touch(id:string) { db().runSync('UPDATE wrong_notes SET reviewed=? WHERE id=?',Date.now(),id); }
export function star(id:string) { db().runSync('UPDATE wrong_notes SET favorite=1-favorite WHERE id=?',id); }
export function editNote(id:string,title:string,memo:string) { db().runSync('UPDATE wrong_notes SET title=?,memo=? WHERE id=?',title.trim().slice(0,80),memo.slice(0,4000),id); }
// 장시간 요청 도중 삭제·재등록된 노트에는 예전 결과를 쓰지 않는다.
export function cache(id:string,basis:number,revision:string,passages:Passage[]) {
  const now=Date.now();
  db().runSync('UPDATE wrong_notes SET detail=?,basis=?,revision=?,generated=COALESCE(generated,?),refreshed=? WHERE id=? AND (basis IS NULL OR basis<=?)',
    JSON.stringify(passages),basis,revision,now,now,id,basis);
}
