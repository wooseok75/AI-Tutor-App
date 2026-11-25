import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard } from 'react-native';
import { type Message, type Mode, permittedMode, replyTo } from './mockTutor';
import { pickPhoto } from './photos';
import type { Photo } from './photoPolicy';
import { fetchAnalysis, streamChat, type Question, type Turn } from '../services/chat';
import { randomUUID } from 'expo-crypto';
import { appendTranscript } from './voice/session';
import { confirmedQuestion } from './question';
import { practiceAnalysis, undecided, type LearningAnalysis, type LearningTurn } from './learning';
import { previewAnswer, previewQuestion } from './renderSample';

type Request = { body: Question; answerId: number; offline: boolean };
export function useChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, updateDraft] = useState('');
  const hasVoice = useRef(false);
  function setDraft(value: string) {
    if (!value) hasVoice.current = false;
    updateDraft(value);
  }
  function addTranscript(text: string) {
    hasVoice.current = true;
    updateDraft(existing => appendTranscript(existing, text));
  }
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
  const session = useRef('');
  const jobs = useRef(new Set<AbortController>());
  const [analyses, setAnalyses] = useState<Record<number, LearningAnalysis>>({});
  function clearAnalysis() {
    session.current = '';
    for (const job of jobs.current) job.abort();
    jobs.current.clear();
    setAnalyses({});
  }
  // 완료된 답변 ID에만 결과를 연결하므로 늦게 도착한 분석이 다른 턴을 덮어쓰지 않는다.
  async function analyzeTurn(turns: LearningTurn[], paid: boolean) {
    const id = session.current ||= randomUUID();
    const answerId = turns[turns.length - 1].id;
    const job = new AbortController();
    jobs.current.add(job);
    const timer = setTimeout(() => job.abort(), 20000);
    let result = undecided();
    try { result = await fetchAnalysis(id, turns, paid, job.signal); }
    catch { /* 분석 실패는 판단 보류로 처리한다. */ }
    finally { clearTimeout(timer); jobs.current.delete(job); }
    if (session.current === id) setAnalyses(prev => ({ ...prev, [answerId]: result }));
  }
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
  useEffect(() => {
    const running = jobs.current;
    return () => {
      session.current = '';
      for (const job of running) job.abort();
      active.current?.abort(); active.current = null; pickerId.current++;
    };
  }, []);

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
    let analysisAllowed = false;
    let paid = false;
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
        if (request.body.question === previewQuestion && !request.body.image) {
          for (let i = 0; i < previewAnswer.length; i += 16) {
            if (active.current !== controller) return;
            append(previewAnswer.slice(i, i + 16));
            await new Promise(resolve => setTimeout(resolve, 65));
          }
        } else {
          append(replyTo(request.body.question, false, request.body.mode, request.body.history.filter(t => t.role === 'user').map(t => t.content),
            !!request.body.image || request.body.history.some(t => t.image)));
        }
      } else {
        const outcome = await streamChat(request.body, controller.signal, append, () => new Promise(resolve => {
          if (controller.signal.aborted) { resolve('cancel'); return; }
          Alert.alert('유료 AI 요청', '사진을 포함한 질문과 최근 대화를 OpenAI로 전송합니다. 과외 분석도 선택하면 풀이 시도가 있을 때 최근 대화 텍스트로 최대 1회 추가 비용이 발생해요.', [
            { text: '취소', style: 'cancel', onPress: () => resolve('cancel') },
            { text: '답변만', onPress: () => resolve('chat') },
            ...(request.body.mode === '힌트' ? [{ text: '답변과 분석', onPress: () => resolve('both') }] : []),
          ], { cancelable: true, onDismiss: () => resolve('cancel') });
        }), msg => { if (active.current === controller) setPhase(msg); });
        analysisAllowed = outcome.analyze;
        paid = outcome.paid;
      }
      if (active.current !== controller) return;
      history.current = [...request.body.history, { id: request.answerId - 1, role: 'user' as const, content: request.body.question || '첨부한 문제 사진', image: request.body.image },
        { id: request.answerId, role: 'assistant' as const, content: answer.slice(0, 4000) }].slice(-12);
      pending.current = null;
      setStatus('idle');
      if (request.body.mode === '힌트') {
        const turns = history.current.map(({ id, role, content }) => ({ id, role, content }));
        if (request.offline || !analysisAllowed) {
          const result = request.offline ? practiceAnalysis(turns) : undecided();
          setAnalyses(prev => ({ ...prev, [request.answerId]: result }));
        } else void analyzeTurn(turns, paid);
      }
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
    if (pending.current || picking || draft.length > 3900 || (!draft.trim() && !photo)) return;
    const { message, body } = confirmedQuestion(++sequence.current, draft, photo, hasVoice.current,
      permittedMode(mode, solutionAllowed.current), history.current);
    pending.current = { body, answerId: ++sequence.current, offline };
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
    cancel(); history.current = []; clearAnalysis();
    pickerId.current++; setMessages([]); setPhoto(null); setDraft('');
  }
  function setOffline(value: boolean) {
    // 기기 내 연습 문맥을 서버로 전송하지 않는다.
    history.current = [];
    clearAnalysis();
    changeOffline(value);
  }
  return { messages, analyses, draft, setDraft, addTranscript, mode, setMode, canSolve, allowSolution, photo, setPhoto, choosePhoto, picking, phase, status, error, offline, setOffline,
    send, retry: respond, reset, cancel, failNext, setFailNext };
}
export type ChatState = ReturnType<typeof useChat>;
