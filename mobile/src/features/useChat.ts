import { useEffect, useRef, useState } from 'react';
import { type Message, type Mode, replyTo } from './mockTutor';

export function useChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sample, setSample] = useState(false);
  const [mode, setMode] = useState<Mode>('풀이');
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [failNext, setFailNext] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<{ message: Message; mode: Mode } | null>(null);
  const sequence = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  // 재시도에서는 보관한 요청을 사용해 질문 말풍선의 중복을 막는다.
  function respond() {
    const request = pending.current;
    if (!request || timer.current !== undefined) return;
    setStatus('loading');
    const simulateError = failNext;
    setFailNext(false);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      if (simulateError) { setStatus('error'); return; }
      const answer: Message = { id: ++sequence.current, role: 'tutor', text: replyTo(request.message.text, !!request.message.sample, request.mode) };
      setMessages(previous => [...previous, answer]);
      pending.current = null;
      setStatus('idle');
    }, 650);
  }
  function send() {
    if (pending.current || (!draft.trim() && !sample)) return;
    const message: Message = { id: ++sequence.current, role: 'user', text: draft.trim(), sample };
    pending.current = { message, mode };
    setMessages(previous => [...previous, message]);
    setDraft(''); setSample(false);
    respond();
  }
  function reset() {
    clearTimeout(timer.current); timer.current = undefined; pending.current = null;
    setStatus('idle'); setMessages([]); setSample(false); setDraft('');
  }
  return { messages, draft, setDraft, mode, setMode, sample, setSample, status, send, retry: respond, reset, failNext, setFailNext };
}
export type ChatState = ReturnType<typeof useChat>;
