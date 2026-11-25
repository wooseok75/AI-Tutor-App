import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard } from 'react-native';
import { type Message, type Mode, permittedMode, replyTo } from './mockTutor';
import { pickPhoto } from './photos';
import type { Photo } from './photoPolicy';
import { streamChat, type Question, type Turn } from '../services/chat';
import { previewAnswer, previewQuestion } from './renderSample';

type Request = { body: Question; answerId: number; offline: boolean };
export function useChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [picking, setPicking] = useState(false);
  const [phase, setPhase] = useState('');
  const pickerId = useRef(0);
  const selecting = useRef(false);
  const [mode, changeMode] = useState<Mode>('힌트');
  const solutionAllowed = useRef(false);
  const [canSolve, setCanSolve] = useState(false);
  const [offline, changeOffline] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');
  const [failNext, setFailNext] = useState(false);
  const pending = useRef<Request | null>(null);
  const active = useRef<AbortController | null>(null);
  const history = useRef<Turn[]>([]);
  const sequence = useRef(0);
  // 설정을 읽기 전과 잠금 중에는 메뉴·전송·재시도가 같은 권한을 사용한다.
  const allowSolution = useCallback((allowed: boolean) => {
    solutionAllowed.current = allowed;
    setCanSolve(allowed);
    if (allowed) return;
    changeMode('힌트');
    if (pending.current?.body.mode === '풀이') {
      if (active.current) {
        active.current.abort();
        active.current = null;
        setStatus('error');
        setError('풀이 모드가 잠겼어요. AI 과외 모드로 다시 시도할 수 있어요.');
      }
      pending.current.body = { ...pending.current.body, mode: '힌트' };
    }
  }, []);
  function setMode(value: Mode) {
    changeMode(permittedMode(value, solutionAllowed.current));
  }
  useEffect(() => () => { active.current?.abort(); active.current = null; pickerId.current++; }, []);

  async function selectPhoto(camera: boolean) {
    if (selecting.current) return;
    selecting.current = true;
    const id = ++pickerId.current;
    setPicking(true);
    try {
      const next = await pickPhoto(camera);
      if (next && id === pickerId.current) setPhoto(next);
    } catch (e) {
      if (id === pickerId.current) Alert.alert('사진을 가져올 수 없어요', e instanceof Error && /[가-힣]/.test(e.message) ? e.message : '다른 사진을 선택하거나 다시 촬영해 주세요.');
    } finally { selecting.current = false; setPicking(false); }
  }
  function choosePhoto() {
    Keyboard.dismiss();
    Alert.alert('문제 사진 첨부', '사진을 가져올 방법을 선택하세요.', [
      { text: '취소', style: 'cancel' }, { text: '갤러리', onPress: () => void selectPhoto(false) },
      { text: '카메라', onPress: () => void selectPhoto(true) },
    ]);
  }

  // 재시도는 같은 질문과 답변 ID를 사용하고, 완료된 턴만 문맥에 추가한다.
  async function respond() {
    const request = pending.current;
    if (!request || active.current) return;
    request.body = { ...request.body, mode: permittedMode(request.body.mode, solutionAllowed.current) };
    const controller = new AbortController();
    active.current = controller;
    setPhase(request.offline ? '모의 답변 준비 중…' : '서버 설정 확인 중…');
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
        if (request.body.image || request.body.history.some(t => t.image)) {
          append(request.body.mode === '힌트' ? '**모의 사진 힌트** · 사진 속 조건을 먼저 찾아보세요.' : '**모의 사진 답변** · 사진을 받았어요. 실제 분석에서는 문제 조건과 수식을 읽고 단계별로 설명해요.');
        } else if (request.body.question === previewQuestion) {
          for (let i = 0; i < previewAnswer.length; i += 16) {
            if (active.current !== controller) return;
            append(previewAnswer.slice(i, i + 16));
            await new Promise(resolve => setTimeout(resolve, 65));
          }
        } else {
          append(replyTo(request.body.question, false, request.body.mode));
        }
      } else {
        await streamChat(request.body, controller.signal, append, () => new Promise<boolean>(resolve => {
          if (controller.signal.aborted) { resolve(false); return; }
          Alert.alert('유료 AI 요청', '질문과 최근 대화 문맥(첨부된 문제 사진 포함)을 OpenAI에 보내면 토큰 비용이 발생합니다. 이번 요청을 전송할까요?', [
            { text: '취소', style: 'cancel', onPress: () => resolve(false) },
            { text: '동의하고 전송', onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) });
        }), msg => { if (active.current === controller) setPhase(msg); });
      }
      if (active.current !== controller) return;
      history.current = [...request.body.history, { role: 'user' as const, content: request.body.question || '첨부한 문제 사진', image: request.body.image },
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
    if (pending.current || picking || (!draft.trim() && !photo)) return;
    const message: Message = { id: ++sequence.current, role: 'user', text: draft.trim(), photo: photo ?? undefined };
    // 새 사진이 있으면 이전 사진 픽셀은 제외하고, 후속 질문에는 최근 사진 한 장만 포함한다.
    const context = photo ? history.current.map(({ role, content }) => ({ role, content })) : history.current;
    pending.current = { body: { question: message.text, mode: permittedMode(mode, solutionAllowed.current), history: context, image: photo?.uri.slice('data:image/jpeg;base64,'.length) }, answerId: ++sequence.current, offline };
    setMessages(previous => [...previous, message]);
    setDraft(''); setPhoto(null);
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
    pickerId.current++; setMessages([]); setPhoto(null); setDraft('');
  }
  function setOffline(value: boolean) {
    // 기기 내 연습 문맥을 서버로 전송하지 않는다.
    history.current = [];
    changeOffline(value);
  }
  return { messages, draft, setDraft, mode, setMode, canSolve, allowSolution, photo, setPhoto, choosePhoto, picking, phase, status, error, offline, setOffline,
    send, retry: respond, reset, cancel, failNext, setFailNext };
}
export type ChatState = ReturnType<typeof useChat>;
