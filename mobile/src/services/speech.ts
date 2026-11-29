import { fetch } from './transport';
import { File } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import type { VoiceResult } from '../features/voice/session';
import { voiceFailure } from '../features/voice/diagnostics';

// 연결 지연 중에도 취소가 가능하며 종료 시 녹음 파일을 해제한다.
async function withTimeout<T>(signal: AbortSignal, work: (bounded: AbortSignal) => Promise<T>): Promise<T> {
  const local = new AbortController();
  const abort = () => local.abort();
  signal.addEventListener('abort', abort);
  if (signal.aborted) abort();
  const timer = setTimeout(abort, 35000);
  try { return await work(local.signal); }
  finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
}

function base() {
  const url = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '');
  if (!url) throw voiceFailure('서버 연결', 'speech/base', '모바일 .env에 서버 주소를 설정해 주세요.');
  return url + '/speech';
}
export async function speechProvider(signal: AbortSignal): Promise<'mock' | 'openai'> {
  return withTimeout(signal, async bounded => {
    const url = base() + '/config';
    const response = await fetch(url, { signal: bounded }).catch(e => {
      throw voiceFailure('서버 연결', 'speechProvider/GET /speech/config', bounded.aborted ? '설정 조회가 중단되었거나 시간이 초과됐어요.' : 'PC의 Wi-Fi 주소와 모바일 .env, 서버 실행 상태를 확인해 주세요.', e);
    });
    if (!response.ok) throw voiceFailure('서버 설정', 'speechProvider/GET /speech/config', '전사 서버의 설정 경로를 확인해 주세요.', undefined, response.status);
    const data = await response.json().catch(e => { throw voiceFailure('서버 설정', 'speechProvider/json', '설정 응답을 읽지 못했어요.', e); });
    const provider = data?.provider;
    if (provider !== 'mock' && provider !== 'openai') throw voiceFailure('서버 설정', 'speechProvider/provider', '모의 또는 실제 전사 설정이 필요해요.');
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
    let file: File | Blob;
    try { file = uri.startsWith('blob:') ? await (await globalThis.fetch(uri)).blob() : new File(uri); }
    catch (e) { throw voiceFailure('파일 전송', 'transcribe/File', '임시 녹음 파일을 열지 못했어요.', e); }
    const response = await fetch(base() + '/transcriptions', { method: 'POST', signal: bounded, body: file,
      headers: { 'Content-Type': file.type.split(';')[0] === 'audio/webm' ? 'audio/webm' : 'audio/mp4', 'X-Recording-ID': randomUUID(),
        'X-STT-Approved': provider === 'openai' ? 'yes' : 'no', 'X-STT-Mock': provider === 'mock' ? 'yes' : 'no',
        'X-Mock-Failure': fail ? 'yes' : 'no' } }).catch(e => {
          throw voiceFailure('파일 전송', 'transcribe/POST /speech/transcriptions', '녹음 파일을 전송하지 못했어요. 서버 연결을 확인해 주세요.', e);
        });
    if (!response.ok) {
      const errors: Record<number, string> = { 413: '녹음이 너무 커요.', 422: '녹음이 비었거나 30초를 넘었어요.',
        428: '서버 모드가 바뀌었어요. 전송 설정을 다시 확인해 주세요.', 429: '전사 한도에 도달했어요. 잠시 후 다시 시도해 주세요.',
        504: '전사 시간이 초과됐어요.' };
      throw voiceFailure('음성 전사', 'transcribe/POST /speech/transcriptions', errors[response.status] ?? '전사 서버에서 처리하지 못했어요.', undefined, response.status);
    }
    const data = await response.json().catch(e => { throw voiceFailure('음성 전사', 'transcribe/json', '전사 응답을 읽지 못했어요.', e); });
    if (!['mock', 'openai'].includes(data?.provider) || typeof data.text !== 'string' || !data.text.trim()) throw voiceFailure('음성 전사', 'transcribe/text', '전사 결과가 비어 있어요.');
    return { provider: data.provider, text: data.text };
  });
}
