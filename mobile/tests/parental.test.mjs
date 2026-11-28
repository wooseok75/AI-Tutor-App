import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { createPolicy } from '../src/features/parental/policy.ts';
import { permittedMode, replyTo, sampleQuestion } from '../src/features/mockTutor.ts';

function device() {
  let raw = null;
  let time = 100;
  const storage = { read: async () => raw, write: async value => { raw = value; } };
  return { restart: () => createPolicy(storage, () => randomBytes(16), () => time),
    advance: ms => { time += ms; }, storage };
}
test('등록, 잠금, 변경, 재시작, 인증 해제', async () => {
  const d = device();
  const p = d.restart();
  assert.deepEqual(await p.load(), { registered: false, locked: false });
  await assert.rejects(p.apply('register', '', '12345'), /6자리/);
  await p.apply('register', '', '012345');
  assert.ok(!Object.values(JSON.parse(await d.storage.read())).includes('012345'));
  await assert.rejects(p.apply('register', '', '111111'), /이미/);
  await assert.rejects(p.apply('lock', '999999', ''), /일치/);
  await p.apply('lock', '012345', '');
  assert.deepEqual(await d.restart().load(), { registered: true, locked: true });
  await assert.rejects(p.apply('change', '999999', '654321'), /일치/);
  assert.equal((await p.apply('change', '012345', '654321')).locked, true);
  await assert.rejects(p.apply('unlock', '012345', ''), /일치/);
  assert.equal((await p.apply('unlock', '654321', '')).locked, false);
});
test('5회 오입력 후 앱 재시작과 다른 설정 작업에서도 5분간 제한', async () => {
  const d = device();
  const p = d.restart();
  await p.apply('register', '', '123456');
  for (let i = 0; i < 5; i++) await assert.rejects(d.restart().apply('change', '000000', '111111'), /일치|5분/);
  d.advance(299999);
  await assert.rejects(d.restart().apply('lock', '123456', ''), /남은 시간/);
  d.advance(1);
  assert.equal((await p.apply('lock', '123456', '')).locked, true);
});
test('손상된 기록은 등록으로 덮어쓸 수 없고 중복 제출은 한 건만 처리한다', async () => {
  const d = device();
  const p = d.restart();
  const registration = p.apply('register', '', '123456');
  await assert.rejects(p.apply('register', '', '123456'), /처리/);
  await registration;
  await d.storage.write('{}');
  await assert.rejects(p.load());
  await assert.rejects(p.apply('register', '', '123456'));
  assert.equal(await d.storage.read(), '{}');
});
test('풀이 요청 재시도 시 현재 권한에 따라 기존 과외 응답을 사용한다', () => {
  assert.equal(permittedMode('풀이', true), '풀이');
  const retry = permittedMode('풀이', false);
  assert.equal(retry, '힌트');
  assert.doesNotMatch(replyTo(sampleQuestion, false, retry), /x = 4/);
});
