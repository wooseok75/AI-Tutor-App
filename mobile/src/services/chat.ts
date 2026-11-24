import { fetch } from 'expo/fetch';
import type { Mode } from '../features/mockTutor';

export type Turn = { role: 'user' | 'assistant'; content: string };
export type Question = { question: string; mode: Mode; history: Turn[] };

// 줄 단위로 디코딩하여 조각난 이벤트와 한 번에 수신한 여러 이벤트를 모두 처리한다.
export async function streamChat(question: Question, signal: AbortSignal, delta: (text: string) => void) {
  const base = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '');
  if (!base) throw new Error('모바일 .env에 PC의 서버 주소를 설정해 주세요.');
  const response = await fetch(base + '/chat', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(question),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error('분당 질문 한도에 도달했어요. 잠시 후 다시 시도해 주세요.');
    if (response.status === 503) throw new Error('튜터 서버 설정을 확인해 주세요.');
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
      buffer += decoder.decode(value);
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.type === 'done') return;
        if (event.type === 'error') throw new Error(event.message);
        if (event.type === 'delta') delta(event.text);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
