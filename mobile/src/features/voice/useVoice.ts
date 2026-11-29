import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import { createCapture } from './native';
import { voiceSession, type VoiceResult, type VoiceStage } from './session';
import { speechProvider, transcribe } from '../../services/speech';
import { voiceFailure } from './diagnostics';

let owner: ReturnType<typeof voiceSession> | null = null;
function confirmRecording(provider: VoiceResult['provider'], signal: AbortSignal): Promise<VoiceResult['provider'] | false> {
  const message = provider === 'device' ? '기기 안에서만 녹음하고 예시 문장을 입력해요.' :
    provider === 'mock' ? '녹음 파일을 연결된 FastAPI 서버로 보내 모의 전사를 확인해요.' :
    '무료 서버 모의 전사는 FastAPI에서 예시 문장을 반환해요. 유료 전사는 녹음을 OpenAI에 보내며 음성 길이에 따라 비용이 발생해요.';
  return new Promise(resolve => {
    const cancel = () => done(false);
    function done(value: VoiceResult['provider'] | false) { signal.removeEventListener('abort', cancel); resolve(value); }
    if (signal.aborted) return done(false);
    signal.addEventListener('abort', cancel);
    Alert.alert(provider === 'openai' ? '유료 음성인식' : '모의 음성인식', message, [
      { text: '취소', style: 'cancel', onPress: cancel },
      ...(provider === 'openai' ? [{ text: '무료 서버 모의 전사', onPress: () => done('mock') }] : []),
      { text: provider === 'openai' ? '유료 전사에 동의' : '동의하고 녹음', onPress: () => done(provider) },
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
    if (owner || (Platform.OS!=='web' && AppState.currentState !== 'active')) return;
    let provider: VoiceResult['provider'] = 'device';
    let currentSignal: AbortSignal;
    const session = voiceSession({
      async prepare(signal) {
        currentSignal = signal;
        if (!offline) provider = await speechProvider(signal);
        const selected = await confirmRecording(provider, signal);
        if (!selected || signal.aborted) return false;
        provider = selected;
        if (Platform.OS==='web') return true;
        requestingPermission.current = true;
        try {
          const permission = await requestRecordingPermissionsAsync().catch(e => {
            throw voiceFailure('마이크 권한', 'requestRecordingPermissionsAsync', '기기의 마이크 권한 상태를 확인해 주세요.', e);
          });
          if (!permission.granted) throw voiceFailure('마이크 권한', 'requestRecordingPermissionsAsync', permission.canAskAgain ? '마이크 접근을 허용해 주세요.' : '기기 설정에서 마이크 권한을 허용해 주세요.');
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
