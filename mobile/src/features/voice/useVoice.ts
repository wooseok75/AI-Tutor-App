import { useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { createCapture } from './native';
import { voiceSession, type VoiceResult, type VoiceStage } from './session';
import { speechProvider, transcribe } from '../../services/speech';

let owner: ReturnType<typeof voiceSession> | null = null;
function confirmRecording(provider: VoiceResult['provider'], signal: AbortSignal): Promise<boolean> {
  const message = provider === 'device' ? '기기 안에서만 녹음하고 예시 문장을 입력해요.' :
    provider === 'mock' ? '녹음 파일을 연결된 FastAPI 서버로 보내 모의 전사를 확인해요.' :
    '녹음 파일을 FastAPI 서버를 통해 OpenAI에 보내며 음성 길이에 따라 비용이 발생해요. 이번 녹음을 전송할까요?';
  return new Promise(resolve => {
    const cancel = () => done(false);
    function done(value: boolean) { signal.removeEventListener('abort', cancel); resolve(value); }
    if (signal.aborted) return done(false);
    signal.addEventListener('abort', cancel);
    Alert.alert(provider === 'openai' ? '유료 음성인식' : '모의 음성인식', message, [
      { text: '취소', style: 'cancel', onPress: cancel }, { text: '동의하고 녹음', onPress: () => done(true) },
    ], { cancelable: true, onDismiss: cancel });
  });
}
export function useVoice(offline: boolean, fail: boolean, consumeFailure: () => void, append: (text: string) => void) {
  const [stage, setStage] = useState<VoiceStage>('idle');
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState('');
  const alive = useRef(true);
  const job = useRef<ReturnType<typeof voiceSession> | null>(null);
  const requestingPermission = useRef(false);
  useEffect(() => {
    alive.current = true;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background' || (state === 'inactive' && !requestingPermission.current)) job.current?.cancel();
    });
    return () => { alive.current = false; job.current?.cancel(); sub.remove(); };
  }, []);
  useEffect(() => {
    if (stage !== 'recording') return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.min(30, Math.floor((Date.now() - start) / 1000))), 200);
    return () => clearInterval(timer);
  }, [stage]);
  async function start() {
    if (owner || AppState.currentState !== 'active') return;
    let provider: VoiceResult['provider'] = 'device';
    let currentSignal: AbortSignal;
    const session = voiceSession({
      async prepare(signal) {
        currentSignal = signal;
        if (!offline) provider = await speechProvider(signal);
        if (!await confirmRecording(provider, signal) || signal.aborted) return false;
        requestingPermission.current = true;
        try {
          const permission = await requestRecordingPermissionsAsync();
          if (!permission.granted) throw new Error(permission.canAskAgain ? '음성 질문을 사용하려면 마이크 접근을 허용해 주세요.' : '기기 설정에서 마이크 권한을 허용해 주세요.');
        } finally { requestingPermission.current = false; }
        return AppState.currentState === 'active';
      },
      capture: () => createCapture(currentSignal),
      async transcribe(uri, signal) {
        const simulate = fail && provider !== 'openai';
        if (simulate) consumeFailure();
        return transcribe(uri, provider, simulate, signal);
      },
      stage: value => { if (alive.current) setStage(value); },
      result: value => {
        append(value.text);
        setNotice((value.provider === 'openai' ? '전사 완료' : '모의 전사 완료') + ' · 수식과 숫자를 확인한 뒤 전송해 주세요.');
      },
      error: setNotice,
    });
    owner = job.current = session;
    setNotice(''); setSeconds(0);
    try { await session.run(); }
    catch { if (alive.current) setNotice('녹음 정리를 완료하지 못했어요. 앱을 다시 열어 주세요.'); }
    finally { owner = job.current = null; }
  }
  return { stage, seconds, notice, start, stop: () => job.current?.stop(), cancel: () => job.current?.cancel() };
}
