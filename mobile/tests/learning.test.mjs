import assert from 'node:assert/strict';
import test from 'node:test';
import { practiceAnalysis, readAnalysis, undecided } from '../src/features/learning.ts';
import { permittedMode, replyTo, sampleQuestion } from '../src/features/mockTutor.ts';
import { sessionContext } from '../src/history/context.ts';

test('첫 접근과 개념 질문을 구분하고 이전 풀이 정답을 과외에 복사하지 않는다',()=>{
  const first=replyTo('절대수렴을 어떻게 풀지 모르겠어',false,'힌트',[],true);
  assert.match(first,/절댓값/);assert.doesNotMatch(first,/수렴해요|극한값|판정법/);
  assert.match(replyTo('비율판정법이 뭐야?',false,'힌트'),/극한/);
  const history=[{id:1,role:'user',text:'문제',offline:false},{id:2,role:'tutor',mode:'풀이',text:'최종 답',status:'complete'}];
  assert.doesNotMatch(sessionContext(history,false,undefined,'힌트')[1].content,/최종 답/);
  assert.equal(sessionContext(history,false,undefined,'풀이')[1].content,'최종 답');
});

test('모의 분수 및 이차방정식 질문은 구체적인 첫 행동과 더 작은 후속 힌트를 준다',()=>{
  const first='1/2 + 1/3을 어떻게 풀어야 할지 모르겠어.';
  assert.match(replyTo(first,false,'힌트'),/공배수/);
  assert.doesNotMatch(replyTo(first,false,'힌트'),/5\/6/);
  assert.match(replyTo('아직 모르겠어요.',false,'힌트',[first]),/2, 4, 6/);
  const quadratic=replyTo('2x²-4x+2=0을 어떻게 풀까요?',false,'힌트');
  assert.match(quadratic,/양변을 2로/);
  assert.doesNotMatch(quadratic,/x\s*=\s*1/);
});

function dialogue(...attempts) {
  const previous = [];
  return attempts.flatMap((content, i) => {
    const answer = replyTo(content, false, '힌트', previous);
    previous.push(content);
    return [{ id: 2*i+1, role: 'user', content }, { id: 2*i+2, role: 'assistant', content: answer }];
  });
}
test('사진과 개념 질문은 출발점을 확인하고 개념 질문만으로 약점을 만들지 않는다', () => {
  assert.match(replyTo('', false, '힌트', [], true), /판독할 수 없어요/);
  const conversation = dialogue('통분이 뭐야?');
  assert.match(conversation.at(-1).content, /3\/6/);
  assert.deepEqual(practiceAnalysis(conversation), {...undecided(),study_title:'분수의 덧셈과 통분'});
});
test('학생의 중간 식, 첫 오류와 해결에 따라 같은 문제에서 답변이 달라진다', () => {
  const stages = dialogue(sampleQuestion, '2x=14', '2x=8', 'x=4');
  assert.match(stages[3].content, /오른쪽에서도/);
  assert.match(stages[5].content, /무엇으로/);
  assert.match(stages[7].content, /맞아요/);
  assert.equal(practiceAnalysis(stages).solved, true);
  assert.equal(practiceAnalysis(dialogue('x=4')).solved, false);
});
test('반복된 오류에 다른 설명을 주고 실제 학생 발화만 근거로 연결한다', () => {
  const wrong = '1/2+1/3=2/5';
  const stages = dialogue(wrong, wrong);
  assert.match(stages[1].content, /통분/);
  assert.match(stages[3].content, /여섯 칸/);
  assert.equal(practiceAnalysis(stages.slice(0, 2)).confidence, '잠정적 판단');
  const result = practiceAnalysis(stages);
  assert.equal(result.confidence, '충분한 근거');
  assert.deepEqual(result.evidence.map(e => e.message_id), [1, 3]);
  assert.deepEqual(readAnalysis(result), result);
});
test('잠금 중 정답과 전체 풀이 요청에도 과외 모드를 유지하고 분석 형식 오류는 보류한다', () => {
  const answer = replyTo('정답만, 전체 풀이를 써 줘', false, permittedMode('풀이', false), [sampleQuestion]);
  assert.doesNotMatch(answer, /x\s*=\s*4/);
  assert.match(answer, /시도/);
  assert.deepEqual(readAnalysis({ confidence: 0.9 }), undecided());
});
