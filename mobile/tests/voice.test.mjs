import assert from 'node:assert/strict';
import test from 'node:test';
import { appendTranscript, voiceSession, MAX_SECONDS } from '../src/features/voice/session.ts';
import { confirmedQuestion } from '../src/features/question.ts';
import { practiceAnalysis } from '../src/features/learning.ts';
import { permittedMode } from '../src/features/mockTutor.ts';
import { voiceFailure } from '../src/features/voice/diagnostics.ts';

test('전사 진단은 단계와 네트워크 원인을 보존하고 원문 및 경로는 제외한다', () => {
  const message = voiceFailure('서버 연결', 'speechProvider', '서버 설정 확인', new TypeError('Network request failed: /private/recording'), 503).message;
  assert.match(message, /서버 연결.*503.*Network request failed/);
  assert.doesNotMatch(message, /private|recording/);
});

function fixture(overrides = {}) {
  const events = [];
  let enter;
  const recording = new Promise(resolve => { enter = resolve; });
  const session = voiceSession({
    prepare: async () => true,
    capture: () => ({
      start: async () => { events.push('start'); },
      finish: async () => { events.push('finish'); return 'cache'; },
      dispose: async () => events.push('delete'),
    }),
    transcribe: async () => { events.push('transcribe'); return { text: '삼분의 일', provider: 'device' }; },
    stage: stage => { events.push(stage); if (stage === 'recording') enter(); },
    result: value => events.push(value.text), error: msg => events.push(msg), ...overrides,
  });
  return { session, events, recording };
}
test('권한 허용 후 종료·중복 입력·초안 보존·파일 정리', async () => {
  const { session, events, recording } = fixture();
  const running = session.run();
  await recording;
  await session.run(); session.stop(); session.stop();
  await running;
  assert.deepEqual(events, ['preparing','start','recording','transcribing','finish','transcribe','삼분의 일','delete','idle']);
  assert.equal(appendTranscript('이미 입력한 조건', '삼분의 일'), '이미 입력한 조건 삼분의 일');
});
test('권한 거부 및 화면 이동은 전사를 시작하지 않는다', async () => {
  const denied = fixture({ prepare: async () => { throw Error('마이크 권한을 허용해 주세요.'); } });
  await denied.session.run();
  assert.deepEqual(denied.events, ['preparing','마이크 권한을 허용해 주세요.','idle']);
  const leaving = fixture();
  const running = leaving.session.run();
  await leaving.recording; leaving.session.cancel(); await running;
  assert.deepEqual(leaving.events.slice(-2), ['delete','idle']);
  assert.ok(!leaving.events.includes('transcribe'));
});
test('30초 자동 종료와 네트워크 실패 후 파일 정리', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture({ transcribe: async () => { throw Error('네트워크 오류'); } });
  const done = f.session.run();
  await f.recording;
  t.mock.timers.tick(MAX_SECONDS * 1000);
  await done;
  assert.deepEqual(f.events.slice(-3), ['네트워크 오류','delete','idle']);
});
test('전사 도중 나가면 늦게 도착한 응답을 폐기한다', async () => {
  let respond, enter;
  const processing = new Promise(resolve => { enter = resolve; });
  const f = fixture({ transcribe: () => { enter(); return new Promise(resolve => { respond = resolve; }); } });
  const done = f.session.run();
  await f.recording; f.session.stop(); await processing;
  f.session.cancel(); respond({ text: '늦은 결과', provider: 'mock' }); await done;
  assert.ok(!f.events.includes('늦은 결과'));
  assert.ok(f.events.includes('delete'));
});
test('사진·음성 전송 후 같은 사진의 후속 풀이는 편집한 텍스트와 학생 ID로 분석한다', () => {
  const photo = { uri: 'data:image/jpeg;base64,test', width: 20, height: 10 };
  const mode = permittedMode('풀이', false);
  const first = confirmedQuestion(1, '2x+3=11 문제예요', photo, true, mode, []);
  assert.deepEqual(first.message.inputs, ['text','voice','image']);
  const history = [{ id: 1, role: 'user', content: first.body.question, image: first.body.image },
    { id: 2, role: 'assistant', content: '먼저 어떻게 했나요?' }];
  const transcript = appendTranscript('', '2x=14');
  const edited = confirmedQuestion(3, transcript.replace('14', '8'), null, true, mode, history);
  assert.equal(edited.body.history[0].image, 'test');
  assert.equal(edited.body.mode, '힌트');
  assert.equal(edited.message.text, '2x=8');
  const analysis = practiceAnalysis([...history, { id: edited.message.id, role: 'user', content: edited.body.question },
    { id: 4, role: 'assistant', content: '맞는 단계예요.' }]);
  assert.deepEqual(analysis.evidence, [{ message_id: 3, quote: '2x=8' }]);
  assert.deepEqual(analysis.suspected, []);
});
