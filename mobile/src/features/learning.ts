export type LearningTurn = { id: number; role: 'user' | 'assistant'; content: string };
const errorTypes = ['기본 개념 이해 부족', '선수 개념 이해 부족', '공식 적용 오류', '계산 실수',
  '문제 조건 해석 오류', '논리적 추론 오류', '문제 해결 전략 부족', '분석 근거 부족'] as const;
export type LearningAnalysis = {
  subject: string; unit: string; core: string[]; understood: string[]; suspected: string[];
  error_type: typeof errorTypes[number]; evidence: { message_id: number; quote: string }[];
  confidence: '근거 부족' | '잠정적 판단' | '충분한 근거';
  state: '탐색' | '시도 중' | '복습 중' | '해결'; review: string[]; solved: boolean;
};
export function undecided(): LearningAnalysis {
  return { subject: '', unit: '', core: [], understood: [], suspected: [], evidence: [], review: [],
    confidence: '근거 부족', error_type: '분석 근거 부족', state: '탐색', solved: false };
}
// 분석 응답의 형식이 맞지 않으면 이미 완료된 채팅은 유지하고 판단만 보류한다.
export function readAnalysis(data: unknown): LearningAnalysis {
  if (!data || typeof data !== 'object') return undecided();
  const a = data as LearningAnalysis;
  if (typeof a.subject !== 'string' || typeof a.unit !== 'string' || typeof a.solved !== 'boolean'
    || !errorTypes.includes(a.error_type) || !['근거 부족', '잠정적 판단', '충분한 근거'].includes(a.confidence)
    || !['탐색', '시도 중', '복습 중', '해결'].includes(a.state)
    || ![a.core, a.understood, a.suspected, a.review].every(v => Array.isArray(v) && v.every(x => typeof x === 'string'))
    || !Array.isArray(a.evidence) || !a.evidence.every(e => e && Number.isInteger(e.message_id) && typeof e.quote === 'string')) return undecided();
  return a;
}

// 기기 내 시연에는 정해진 예시만 분석한다.
export function practiceAnalysis(turns: LearningTurn[]): LearningAnalysis {
  const a = undecided();
  const last = turns.at(-2);
  if (!last) return a;
  const fraction = (t: LearningTurn) => t.role === 'user' && t.content.replace(/\s/g, '') === '1/2+1/3=2/5';
  if (fraction(last)) {
    const evidence = turns.filter(fraction).map(t => ({ message_id: t.id, quote: t.content }));
    return { ...a, subject: '수학', unit: '분수의 덧셈', core: ['통분'], suspected: ['통분'], review: ['통분'],
      error_type: '기본 개념 이해 부족', state: '복습 중', confidence: evidence.length > 1 ? '충분한 근거' : '잠정적 판단', evidence };
  }
  const text = last.content.replace(/\s/g, '');
  if (['4', 'x=4', '2x=8'].includes(text) && turns.some(t => t.role === 'user' && t.content.replace(/\s/g, '').includes('2x+3=11'))) {
    const solved = text !== '2x=8';
    return { ...a, subject: '수학', unit: '일차방정식', core: ['등식의 성질'], understood: ['등식의 성질'],
      confidence: '잠정적 판단', state: solved ? '해결' : '시도 중', solved, evidence: [{ message_id: last.id, quote: last.content }] };
  }
  return a;
}
