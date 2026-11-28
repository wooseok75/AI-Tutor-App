import type { Message, Mode } from '../features/mockTutor';
import type { LearningAnalysis } from '../features/learning';
import type { Turn } from '../services/chat';

// 완료된 같은 환경의 턴만 사용한다. 오래된 첫 문제는 최근 다섯 쌍과 함께 보존한다.
export function sessionContext(messages:Message[], offline:boolean, analysis?:LearningAnalysis, mode?:Mode): Turn[] {
  const pairs:Turn[][] = [];
  for (let i=0;i+1<messages.length;i++) {
    const user=messages[i], answer=messages[i+1];
    if (user.role!=='user' || answer.role!=='tutor' || answer.status!=='complete' || user.offline!==offline) continue;
    pairs.push([{id:user.id,role:'user',content:(user.text || '첨부한 문제 사진').slice(0,4000)},
      {id:answer.id,role:'assistant',content:mode==='힌트' && answer.mode==='풀이'
        ? '이전 풀이 모드 응답이에요. 학생이 직접 제출한 풀이만 이해의 근거로 사용해 주세요.' : answer.text.slice(0,4000)}]);
  }
  const selected = pairs.length>6 ? [pairs[0], ...pairs.slice(-5)] : pairs;
  const turns = selected.flat();
  if (analysis?.review.length && turns.length) {
    const last = turns[turns.length-1];
    const note = '\n이전 복습 제안: ' + analysis.review.join(', ').slice(0,160);
    last.content = last.content.slice(0,4000-note.length) + note;
  }
  return turns;
}
