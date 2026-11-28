import type { Question, Turn } from '../services/chat';
import type { Message, Mode } from './mockTutor';
import type { Photo } from './photoPolicy';

// 입력 방식과 관계없이 학생이 전송 버튼을 누른 시점의 텍스트만 질문과 분석의 원문으로 사용한다.
export function confirmedQuestion(id: number, draft: string, photo: Photo | null, fromVoice: boolean, mode: Mode, history: Turn[]) {
  const text = draft.trim();
  const inputs: NonNullable<Message['inputs']> = [];
  if (text) inputs.push('text');
  if (text && fromVoice) inputs.push('voice');
  if (photo) inputs.push('image');
  const message: Message = { id, role: 'user', text, photo: photo ?? undefined, inputs };
  const body: Question = { question: text, mode,
    history: photo ? history.map(({ id, role, content }) => ({ id, role, content })) : history,
    image: photo?.uri.slice('data:image/jpeg;base64,'.length) };
  return { message, body };
}
