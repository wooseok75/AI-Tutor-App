-- 빈 전용 PostgreSQL 데이터베이스에 운영자가 최초 한 번만 적용한다.
BEGIN;
CREATE TABLE demo_ledger_identity (id text PRIMARY KEY);
CREATE TABLE sessions (token text PRIMARY KEY, epoch text NOT NULL, expiry bigint NOT NULL,
                       used integer NOT NULL, unlocked integer NOT NULL);
CREATE TABLE limits (name text PRIMARY KEY, used integer NOT NULL);
CREATE TABLE requests (token text NOT NULL, id text NOT NULL, PRIMARY KEY(token,id));
INSERT INTO demo_ledger_identity VALUES (md5(random()::text || clock_timestamp()::text));
INSERT INTO limits VALUES ('total-units', 0), ('reserved-cents', 0);
COMMIT;
SELECT id AS web_ledger_id FROM demo_ledger_identity;
