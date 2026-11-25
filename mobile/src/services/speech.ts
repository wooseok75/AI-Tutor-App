import { fetch } from 'expo/fetch';
import { File } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import type { VoiceResult } from '../features/voice/session';

// 연결 지연 중에도 취소가 가능하며 종료 시 녹음 파일을 해제한다.
async function withTimeout<T>(signal: AbortSignal, work: (bounded: AbortSignal) => Promise<T>): Promise<T> {
  const local = new AbortController();
  const abort = () => local.abort();
  signal.addEventListener('abort', abort);
  if (signal.aborted) abort();
  const timer = setTimeout(abort, 35000);
  try { return await work(local.signal); }
  catch (err) {
    if (local.signal.aborted && !signal.aborted) throw new Error('서버 응답 시간이 초과됐어요. 다시 녹음해 주세요.');
    throw err;
  } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
}

function base() {
  const url = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '');
  if (!url) throw new Error('모바일 서버 주소를 설정해 주세요.');
  return url + '/speech';
}
export async function speechProvider(signal: AbortSignal): Promise<'mock' | 'openai'> {
  return withTimeout(signal, async bounded => {
    const response = await fetch(base() + '/config', { signal: bounded });
    if (!response.ok) throw new Error('음성 서버 설정을 확인해 주세요.');
    const { provider } = await response.json();
    if (provider !== 'mock' && provider !== 'openai') throw new Error('음성 서버 응답을 확인해 주세요.');
    return provider;
  });
}
export async function transcribe(uri: string, provider: VoiceResult['provider'], fail: boolean, signal: AbortSignal): Promise<VoiceResult> {
  if (provider === 'device') {
    await new Promise(resolve => setTimeout(resolve, 350));
    if (fail) throw new Error('모의 전사 실패예요. 마이크를 눌러 다시 녹음해 주세요.');
    return { provider, text: '엑스가 영으로 갈 때의 극한을 어떻게 구하나요?' };
  }
  return withTimeout(signal, async bounded => {
    const response = await fetch(base() + '/transcriptions', { method: 'POST', signal: bounded, body: new File(uri),
      headers: { 'Content-Type': 'audio/mp4', 'X-Recording-ID': randomUUID(),
        'X-STT-Approved': provider === 'openai' ? 'yes' : 'no', 'X-Mock-Failure': fail ? 'yes' : 'no' } });
    if (!response.ok) {
      const errors: Record<number, string> = { 413: '녹음이 너무 커요.', 422: '녹음이 비었거나 30초를 넘었어요.',
        428: '서버 모드가 바뀌었어요. 전송 설정을 다시 확인해 주세요.', 429: '전사 한도에 도달했어요. 잠시 후 다시 시도해 주세요.',
        504: '전사 시간이 초과됐어요.' };
      throw new Error(errors[response.status] ?? '전사에 실패했어요. 서버 연결을 확인하고 다시 녹음해 주세요.');
    }
    const data = await response.json();
    if (!['mock', 'openai'].includes(data.provider) || typeof data.text !== 'string' || !data.text.trim()) throw new Error('전사 결과가 비어 있어요.');
    return { provider: data.provider, text: data.text };
  });
}
