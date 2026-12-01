import { approveTutor, tutorApproved } from './tutorConsent';
import { fetch } from './transport';
import type { Mode } from '../features/mockTutor';
import { readAnalysis, studyTitle, type LearningTurn } from '../features/learning';

export type Turn = LearningTurn & { image?: string };
export type Question = { question: string; mode: Mode; history: Turn[]; image?: string };

// 줄 단위로 디코딩하여 조각난 이벤트와 한 번에 수신한 여러 이벤트를 모두 처리한다.
export async function streamChat(question: Question, signal: AbortSignal, delta: (text: string) => void,
  phase: (message: string) => void) {
  const base = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '');
  if (!base) throw new Error('모바일 .env에 PC의 서버 주소를 설정해 주세요.');
  const config = await fetch(base + '/chat/config', { signal });
  if (!config.ok) throw new Error('사진 질문을 지원하는 백엔드를 실행해 주세요.');
  const { paid, coachPolicy } = await config.json();
  if (typeof document !== 'undefined' && paid === false)
    throw new Error('실제 AI 체험 서버가 닫혀 있어요. 마이페이지에서 체험 상태를 확인해 주세요.');
  if (typeof paid !== 'boolean') throw new Error('서버의 과금 설정을 확인할 수 없어요.');
  const reviewVersion = 'one-step-review-v1';
  if (paid && question.mode === '힌트' && coachPolicy !== reviewVersion)
    throw new Error('한 단계 과외 검토 기능이 있는 최신 서버를 실행해 주세요.');
  if (paid && !await approveTutor(signal)) throw new Error('유료 전송을 취소했어요.');
  if (signal.aborted) throw new Error('전송을 취소했어요.');
  const hasPhoto = !!question.image || question.history.some(t => !!t.image);
  phase(hasPhoto ? '사진 전송 중…' : '질문 전송 중…');
  const response = await fetch(base + '/chat', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-Tutor-Approved': paid ? 'yes' : 'no', 'X-Coach-Policy': reviewVersion }, body: JSON.stringify(question),
  });
  phase(hasPhoto ? '사진 분석 중…' : '답변 생성 중…');
  if (!response.ok) {
    if (typeof document !== 'undefined') {
      if (response.status === 401) throw new Error('체험 시간이 끝났어요. 마이페이지에서 체험을 종료하고 코드를 다시 입력해 주세요.');
      if (response.status === 429) {
        const detail = await response.json().catch(() => null);
        throw new Error(typeof detail?.detail === 'string' && /한도/.test(detail.detail)
          ? detail.detail : '지금은 요청이 많아요. 잠시 후 다시 시도해 주세요.');
      }
    }
    if (response.status === 429) throw new Error('분당 질문 한도에 도달했어요. 잠시 후 다시 시도해 주세요.');
    if (response.status === 503) throw new Error('튜터 서버 설정을 확인해 주세요.');
    if (response.status === 413) throw new Error('사진이 너무 커요. 문제 부분만 잘라 다시 보내 주세요.');
    if (response.status === 422) throw new Error('사진이나 질문 형식을 확인해 주세요.');
    throw new Error('서버가 질문을 처리하지 못했어요.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('응답을 읽을 수 없어요.');
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error('답변 연결이 중단됐어요.');
      buffer += decoder.decode(value,{stream:true});
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.type === 'done') return { analyze: event.analysisSuggested === true, paid, title:studyTitle(event.studyTitle) };
        if (event.type === 'error') throw new Error(event.message);
        if (event.type === 'delta') delta(event.text);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function fetchAnalysis(sessionId: string, turns: LearningTurn[], paid: boolean, signal: AbortSignal,
  concepts?:{image?:string}) {
  const base = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '');
  if (concepts) {
    if (!base) throw new Error('서버 주소를 확인해 주세요.');
    const config = await fetch(base + '/chat/config',{signal});
    if (!config.ok) throw new Error('분석 서버에 연결하지 못했어요.');
    const state = await config.json();
    if (typeof state.paid!=='boolean' || (typeof document!=='undefined' && !state.paid))
      throw new Error('실제 AI 체험 상태를 확인해 주세요.');
    paid=state.paid;
    if (paid && !await approveTutor(signal)) throw new Error('분석 전송을 취소했어요.');
  }
  if (paid && !tutorApproved()) throw new Error('분석 동의를 확인해 주세요.');
  const response = await fetch(base + '/analysis', { method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'X-Tutor-Approved': paid ? 'yes' : 'no' },
    body: JSON.stringify({ session_id: sessionId, turns, concept_only:concepts?true:undefined,image:concepts?.image }) });
  if (!response.ok) {
    if (response.status===429) throw new Error('분석 요청 한도에 도달했어요.');
    if (response.status===401) throw new Error('체험 시간이 끝났어요. 마이페이지에서 확인해 주세요.');
    throw new Error('학습 분석을 완료하지 못했어요.');
  }
  return readAnalysis(await response.json());
}
