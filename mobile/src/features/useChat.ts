import { useEffect, useRef, useState } from 'react';
import { type Message, type Mode, replyTo, sampleQuestion } from './mockTutor';
import { streamChat, type Question, type Turn } from '../services/chat';
import { previewAnswer, previewQuestion } from './renderSample';

type Request = { body: Question; answerId: number; offline: boolean; sample: boolean };
export function useChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sample, setSample] = useState(false);
  const [mode, setMode] = useState<Mode>('풀이');
  const [offline, changeOffline] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');
  const [failNext, setFailNext] = useState(false);
  const pending = useRef<Request | null>(null);
  const active = useRef<AbortController | null>(null);
  const history = useRef<Turn[]>([]);
  const sequence = useRef(0);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);

  // 재시도는 같은 질문과 답변 ID를 사용하고, 완료된 턴만 문맥에 추가한다.
  async function respond() {
    const request = pending.current;
    if (!request || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setStatus('loading');
    setMessages(prev => prev.filter(m => m.id !== request.answerId));
    let answer = '';
    function append(chunk: string) {
      if (active.current !== controller) return;
      answer += chunk;
      const message: Message = { id: request!.answerId, role: 'tutor', text: answer };
      setMessages(prev => [...prev.filter(m => m.id !== message.id), message]);
    }
    const timeout = setTimeout(() => controller.abort(), 100000);
    try {
      if (request.offline) {
        await new Promise(resolve => setTimeout(resolve, 400));
        if (active.current !== controller) return;
        if (failNext) { setFailNext(false); throw new Error('모의 연결 오류가 발생했어요.'); }
        if (request.body.question === previewQuestion) {
          for (let i = 0; i < previewAnswer.length; i += 16) {
            if (active.current !== controller) return;
            append(previewAnswer.slice(i, i + 16));
            await new Promise(resolve => setTimeout(resolve, 65));
          }
        } else {
          append(replyTo(request.body.question, request.sample, request.body.mode));
        }
      } else {
        await streamChat(request.body, controller.signal, append);
      }
      if (active.current !== controller) return;
      history.current = [...request.body.history, { role: 'user' as const, content: request.body.question },
        { role: 'assistant' as const, content: answer.slice(0, 4000) }].slice(-12);
      pending.current = null;
      setStatus('idle');
    } catch (e) {
      if (active.current !== controller) return;
      setStatus('error');
      setError(controller.signal.aborted ? '응답 시간이 초과됐어요.' :
        e instanceof Error && /[가-힣]/.test(e.message) ? e.message : '서버 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
      clearTimeout(timeout);
      controller.abort();
      if (active.current === controller) active.current = null;
    }
  }
  function send() {
    if (pending.current || (!draft.trim() && !sample)) return;
    const message: Message = { id: ++sequence.current, role: 'user', text: draft.trim(), sample };
    const question = [sample ? sampleQuestion : '', message.text].filter(Boolean).join('\n');
    pending.current = { body: { question, mode, history: history.current }, answerId: ++sequence.current, offline, sample };
    setMessages(previous => [...previous, message]);
    setDraft(''); setSample(false);
    void respond();
  }
  function cancel() {
    active.current?.abort();
    active.current = null;
    pending.current = null;
    setStatus('idle');
  }
  function reset() {
    cancel(); history.current = [];
    setMessages([]); setSample(false); setDraft('');
  }
  function setOffline(value: boolean) {
    // 기기 내 연습 문맥을 서버로 전송하지 않는다.
    history.current = [];
    changeOffline(value);
  }
  return { messages, draft, setDraft, mode, setMode, sample, setSample, status, error, offline, setOffline,
    send, retry: respond, reset, cancel, failNext, setFailNext };
}
export type ChatState = ReturnType<typeof useChat>;
