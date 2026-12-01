export const schemaV1 = `
CREATE TABLE learning_sessions (
  id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, started INTEGER NOT NULL, updated INTEGER NOT NULL,
  solved INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE attachments (
  hash TEXT PRIMARY KEY NOT NULL, bytes INTEGER NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL
);
CREATE TABLE messages (
  session TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE, id INTEGER NOT NULL,
  role TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, mode TEXT NOT NULL,
  offline INTEGER NOT NULL, inputs TEXT NOT NULL, attachment TEXT REFERENCES attachments(hash),
  status TEXT NOT NULL CHECK(status IN ('pending','complete','cancelled','failed')),
  PRIMARY KEY(session,id)
);
CREATE TABLE learning_analyses (
  session TEXT NOT NULL, answer INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(session,answer),
  FOREIGN KEY(session,answer) REFERENCES messages(session,id) ON DELETE CASCADE
);
CREATE INDEX learning_recent ON learning_sessions(updated DESC);
CREATE INDEX message_photo ON messages(attachment);
PRAGMA user_version=1;`;

export const orphanAttachments = 'DELETE FROM attachments WHERE NOT EXISTS (SELECT 1 FROM messages WHERE attachment=hash)';

export const schemaV2 = `
CREATE TABLE wrong_notes (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  session TEXT NOT NULL UNIQUE REFERENCES learning_sessions(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '', saved INTEGER NOT NULL, reviewed INTEGER,
  state TEXT NOT NULL DEFAULT '복습 전' CHECK(state IN ('복습 전','복습 중','복습 완료')),
  memo TEXT NOT NULL DEFAULT '', favorite INTEGER NOT NULL DEFAULT 0,
  detail TEXT, basis INTEGER, revision TEXT, generated INTEGER, refreshed INTEGER
);
PRAGMA user_version=2;`;

export const schemaV3 = `
CREATE TABLE practice_sets (
 id TEXT PRIMARY KEY NOT NULL, note TEXT NOT NULL REFERENCES wrong_notes(id) ON DELETE CASCADE,
 created INTEGER NOT NULL, basis TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
 mock INTEGER NOT NULL
);
CREATE INDEX practice_note ON practice_sets(note,created);
CREATE TABLE practice_problems (
 id TEXT PRIMARY KEY NOT NULL, parent TEXT NOT NULL REFERENCES practice_sets(id) ON DELETE CASCADE,
 position INTEGER NOT NULL, problem TEXT NOT NULL, draft TEXT NOT NULL DEFAULT '',
 submitted INTEGER NOT NULL DEFAULT 0, last_attempt INTEGER, helped INTEGER NOT NULL DEFAULT 0,
 tutor TEXT REFERENCES learning_sessions(id) ON DELETE SET NULL, UNIQUE(parent,position)
);
CREATE TABLE practice_attempts (
 id INTEGER PRIMARY KEY, problem TEXT NOT NULL REFERENCES practice_problems(id) ON DELETE CASCADE,
 response TEXT NOT NULL, grade TEXT NOT NULL, created INTEGER NOT NULL, helped INTEGER NOT NULL,
 tutor TEXT REFERENCES learning_sessions(id) ON DELETE SET NULL, UNIQUE(problem,response,helped)
);
PRAGMA user_version=3;`;

// 세션 단위 UNIQUE를 질문 단위 UNIQUE로 바꾼다. 노트 ID는 그대로 두어 연습·제출 기록을 보존한다.
// 호출자는 트랜잭션 밖에서 foreign_keys를 끄고, 완료 직후 다시 켜야 한다.
export const schemaV4 = `
CREATE TABLE wrong_notes_v4 (
  id TEXT PRIMARY KEY NOT NULL DEFAULT (lower(hex(randomblob(16)))),
  session TEXT NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  question INTEGER,
  title TEXT NOT NULL DEFAULT '', saved INTEGER NOT NULL, reviewed INTEGER,
  state TEXT NOT NULL DEFAULT '복습 전' CHECK(state IN ('복습 전','복습 중','복습 완료')),
  memo TEXT NOT NULL DEFAULT '', favorite INTEGER NOT NULL DEFAULT 0,
  detail TEXT, basis INTEGER, revision TEXT, generated INTEGER, refreshed INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,
  UNIQUE(session,question),
  FOREIGN KEY(session,question) REFERENCES messages(session,id) ON DELETE CASCADE
);
INSERT INTO wrong_notes_v4(id,session,question,title,saved,reviewed,state,memo,favorite,detail,basis,revision,generated,refreshed)
  SELECT id,session,(SELECT MIN(m.id) FROM messages m WHERE m.session=n.session AND m.role='user'),
    title,saved,reviewed,state,memo,favorite,detail,basis,revision,generated,refreshed FROM wrong_notes n;
DROP TABLE wrong_notes;
ALTER TABLE wrong_notes_v4 RENAME TO wrong_notes;
CREATE INDEX wrong_notes_session ON wrong_notes(session);
PRAGMA user_version=4;`;
