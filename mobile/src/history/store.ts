import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { Directory, File, Paths, photoDisplayUri } from './photoFiles';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { schemaV1, schemaV2, schemaV3, schemaV4, orphanAttachments } from './schema';
import { readAnalysis, type LearningAnalysis } from '../features/learning';
import type { Message, Mode } from '../features/mockTutor';
import type { Photo } from '../features/photoPolicy';

const folder = () => new Directory(Paths.document, 'learning-images');
function fileFor(hash: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('사진 식별자를 읽을 수 없어요.');
  return new File(folder(), hash + '.jpg');
}
let connection: SQLiteDatabase | undefined;
// 마이그레이션과 강제 종료 복구는 DB를 처음 열 때 한 번만 실행한다.
export function db() {
  if (connection) return connection;
  const d = openDatabaseSync('learning.db');
  try {
    d.execSync('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON;');
    const version = d.getFirstSync<{user_version:number}>('PRAGMA user_version')!.user_version;
    if (version > 4) throw new Error('앱을 업데이트해 주세요.');
    // 노트 테이블을 재구성해도 연결된 연습 기록이 지워지지 않도록 트랜잭션 전에 전환한다.
    if (version < 4) d.execSync('PRAGMA foreign_keys=OFF;');
    d.withTransactionSync(() => {
      if (!version) d.execSync(schemaV1);
      if (version < 2) d.execSync(schemaV2);
      if (version < 3) d.execSync(schemaV3);
      // 초기 7단계 개발본에서 만든 v3 DB도 이전 제출을 그대로 복원한다.
      if (!d.getFirstSync("SELECT 1 FROM pragma_table_info('practice_problems') WHERE name='last_attempt'")) {
        d.execSync(`ALTER TABLE practice_problems ADD COLUMN last_attempt INTEGER;
          UPDATE practice_problems SET last_attempt=(
            SELECT MAX(id) FROM practice_attempts WHERE problem=practice_problems.id
            AND response=trim(practice_problems.draft)) WHERE submitted=1;`);
      }
      if (version < 4) {
        d.execSync(schemaV4);
        if (d.getFirstSync('PRAGMA foreign_key_check')) throw new Error('학습 기록의 연결을 확인하지 못했어요.');
      } else if (!d.getFirstSync("SELECT 1 FROM pragma_table_info('wrong_notes') WHERE name='archived'")) {
        // 팀원 테스트용 v4 DB도 같은 노트·연습 ID로 연다.
        d.execSync('ALTER TABLE wrong_notes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;');
      }
      d.runSync("UPDATE messages SET status='cancelled' WHERE status='pending'");
    });
    d.execSync('PRAGMA foreign_keys=ON;');
    collectFiles(d);
    connection = d;
    return d;
  } catch (error) { d.closeSync(); throw error; }
}
function collectFiles(d: SQLiteDatabase) {
  d.runSync(orphanAttachments);
  const keep = new Set(d.getAllSync<{hash:string}>('SELECT hash FROM attachments').map(r => r.hash + '.jpg'));
  const dir = folder();
  if (dir.exists) for (const item of dir.list()) {
    if (item instanceof File && !keep.has(item.name)) item.delete();
  }
}
function savePhoto(d: SQLiteDatabase, photo: Photo) {
  const encoded = photoPixels(photo);
  const hash = bytesToHex(sha256(utf8ToBytes(encoded)));
  const file = fileFor(hash);
  if (!file.exists) {
    const used = d.getFirstSync<{n:number}>('SELECT COALESCE(SUM(bytes),0) n FROM attachments')!.n;
    if (used + encoded.length * 0.75 > 100 * 1024 * 1024) throw new Error('사진 저장 한도(100 MiB)에 도달했어요. 이전 기록을 삭제해 주세요.');
    folder().create({ intermediates:true, idempotent:true });
    file.write(encoded, { encoding:'base64' });
  }
  d.runSync('INSERT OR IGNORE INTO attachments VALUES (?,?,?,?)', hash,file.size,photo.width,photo.height);
  return hash;
}
export function photoPixels(photo: Photo) {
  if (photo.uri.startsWith('data:')) return photo.uri.split(',')[1];
  const f = new File(photo.uri);
  const data = f.base64Sync();
  if (bytesToHex(sha256(utf8ToBytes(data))) + '.jpg' !== f.name) throw new Error('저장된 사진이 손상됐어요. 사진을 다시 첨부해 주세요.');
  return data;
}
export type Summary = { id:string; title:string; updated:number; solved:number; thumbnail:string|null; subject:string; unit:string; concepts:string; noteId:string|null; noteCount:number; reviewConcept:string|null };
function displayThumbnail(hash:string) {
  const file=fileFor(hash);
  return file.exists?photoDisplayUri(file.uri):null;
}
export function summaries() {
  return db().getAllSync<Summary>(`SELECT s.*,
    (SELECT id FROM wrong_notes WHERE session=s.id ORDER BY archived,saved DESC,id LIMIT 1) noteId,
    (SELECT COUNT(*) FROM wrong_notes WHERE session=s.id AND archived=0) noteCount,
    (SELECT json_extract(data,'$.review[0]') FROM learning_analyses WHERE session=s.id AND json_extract(data,'$.review[0]') IS NOT NULL ORDER BY answer DESC LIMIT 1) reviewConcept,
    (SELECT attachment FROM messages WHERE session=s.id AND attachment IS NOT NULL ORDER BY id LIMIT 1) thumbnail,
    COALESCE((SELECT json_extract(data,'$.subject') FROM learning_analyses WHERE session=s.id AND json_extract(data,'$.subject')<>'' ORDER BY answer DESC LIMIT 1),'') subject,
    COALESCE((SELECT json_extract(data,'$.unit') FROM learning_analyses WHERE session=s.id AND json_extract(data,'$.unit')<>'' ORDER BY answer DESC LIMIT 1),'') unit,
    COALESCE((SELECT group_concat(json_extract(data,'$.core')||json_extract(data,'$.understood')||json_extract(data,'$.suspected')||json_extract(data,'$.review')) FROM learning_analyses WHERE session=s.id),'') concepts
    FROM learning_sessions s ORDER BY s.updated DESC, s.id`).map(r => ({...r, thumbnail:r.thumbnail ? displayThumbnail(r.thumbnail) : null}));
}
export function beginTurn(session:string, m:Message, mode:Mode, offline:boolean) {
  const d = db(), now = Date.now();
  let savedPhoto: Photo | undefined;
  try {
    d.withTransactionSync(() => {
      d.runSync('INSERT OR IGNORE INTO learning_sessions(id,title,started,updated) VALUES (?,?,?,?)',session,m.text.slice(0,48) || '사진 문제',now,now);
      const hash = m.photo ? savePhoto(d,m.photo) : null;
      if (hash && m.photo) savedPhoto = {...m.photo, uri:photoDisplayUri(fileFor(hash).uri)};
      d.runSync('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?,?)',session,m.id,'user',m.text,now,mode,+offline,JSON.stringify(m.inputs),hash,'complete');
      d.runSync('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?,?)',session,m.id+1,'tutor','',now,mode,+offline,'[]',null,'pending');
      d.runSync('UPDATE learning_sessions SET updated=? WHERE id=?',now,session);
    });
  } catch (error) { collectFiles(d); throw error; }
  return savedPhoto;
}
export function saveReply(session:string,id:number,text:string,status:NonNullable<Message['status']>,mode:Mode) {
  db().withTransactionSync(() => {
    db().runSync('UPDATE messages SET text=?,status=?,mode=? WHERE session=? AND id=?',text,status,mode,session,id);
    if(text.trim()) db().runSync('UPDATE practice_problems SET helped=1 WHERE tutor=? AND helped=0',session);
    db().runSync('UPDATE learning_sessions SET updated=? WHERE id=?',Date.now(),session);
  });
}
// 최신 완료 답변만 바꾼다. 학생 원문·사진·연습 제출은 같은 ID에 그대로 남는다.
export function replaceReply(session:string,id:number,previous:string,text:string,mode:Mode) {
  const d=db();
  d.withTransactionSync(()=>{
    const result=d.runSync("UPDATE messages SET text=?,mode=? WHERE session=? AND id=? AND role='tutor' AND status='complete' AND text=? AND id=(SELECT MAX(id) FROM messages WHERE session=?)",
      text,mode,session,id,previous,session);
    if(!result.changes) throw Error('학습 기록이 바뀌었어요. 기록을 다시 열어 주세요.');
    d.runSync(`UPDATE wrong_notes SET detail=NULL,revision=NULL,basis=NULL WHERE session=? AND
      (question=? OR question=(SELECT json_extract(data,'$.problem_message_id') FROM learning_analyses WHERE session=? AND answer=?))`,session,id-1,session,id);
    d.runSync('DELETE FROM learning_analyses WHERE session=? AND answer=?',session,id);
    d.runSync('UPDATE learning_sessions SET updated=? WHERE id=?',Date.now(),session);
  });
}
export function saveAnalysis(session:string,id:number,value:LearningAnalysis,conceptOnly=false) {
  const d=db();
  let saved=false;
  d.withTransactionSync(() => {
    const previous=d.getFirstSync<{data:string}>('SELECT data FROM learning_analyses WHERE session=? AND answer=?',session,id);
    if (previous) {
      const before=readAnalysis(JSON.parse(previous.data));
      const primary=conceptOnly?before:value;
      value={...primary, core:value.core.length?value.core:before.core,
        subject:value.subject||before.subject,unit:value.unit||before.unit,
        concept_review:value.concept_review||before.concept_review,
        study_title:before.study_title||value.study_title};
    }
    // 삭제 직전에 시작한 분석이 늦게 도착해도 기록을 다시 만들지 않는다.
    saved=!!d.runSync(`INSERT OR REPLACE INTO learning_analyses
      SELECT session,id,? FROM messages WHERE session=? AND id=? AND role='tutor' AND status='complete'`,JSON.stringify(value),session,id).changes;
  });
  return saved;
}
export function restore(session:string) {
  const d = db();
  const rows = d.getAllSync<Message & {attachment:string|null; width:number;height:number;bytes:number; inputList:string}>(
    'SELECT m.*,m.inputs inputList,a.width,a.height,a.bytes FROM messages m LEFT JOIN attachments a ON m.attachment=a.hash WHERE session=? ORDER BY id',session);
  const messages:Message[] = rows.map(r => {
    const f = r.attachment ? fileFor(r.attachment) : null;
    const available = f?.exists && f.size === r.bytes;
    return {id:r.id,role:r.role,text:r.text,created:r.created,mode:r.mode,status:r.status,offline:!!r.offline,inputs:JSON.parse(r.inputList),
      photo:available ? {uri:photoDisplayUri(f.uri),width:r.width,height:r.height} : undefined, missingPhoto:!!f && !available};
  });
  const analyses:Record<number,LearningAnalysis> = {};
  for (const row of d.getAllSync<{answer:number;data:string}>('SELECT answer,data FROM learning_analyses WHERE session=?',session)) {
    analyses[row.answer] = readAnalysis(JSON.parse(row.data));
  }
  return {messages,analyses};
}
export function rename(id:string,title:string) { db().runSync('UPDATE learning_sessions SET title=? WHERE id=?',title.trim().slice(0,80),id); }
export function markSolved(id:string,solved:boolean) { db().runSync('UPDATE learning_sessions SET solved=? WHERE id=?',+solved,id); }
export function removeSessions(id?:string) {
  const d = db();
  d.withTransactionSync(() => {
    if (id) d.runSync('DELETE FROM learning_sessions WHERE id=?',id);
    else d.runSync('DELETE FROM learning_sessions');
    d.runSync(orphanAttachments);
  });
  collectFiles(d);
}
