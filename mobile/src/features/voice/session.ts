export type VoiceStage = 'idle' | 'preparing' | 'recording' | 'transcribing';
export type VoiceResult = { text: string; provider: 'device' | 'mock' | 'openai' };
export type Capture = {
  start(): Promise<void>;
  finish(): Promise<string>;
  dispose(): Promise<void>;
};
export const MAX_SECONDS = 30;
export function appendTranscript(draft: string, text: string) {
  return draft + (draft && !/\s$/.test(draft) ? ' ' : '') + text;
}
type Options = {
  prepare(signal: AbortSignal): Promise<boolean>;
  capture(): Capture;
  transcribe(uri: string, signal: AbortSignal): Promise<VoiceResult>;
  stage(stage: VoiceStage): void;
  result(value: VoiceResult): void;
  error(message: string): void;
};

// 같은 녹음을 두 번 전사하지 않고, 취소 후 도착한 결과가 초안을 수정하지 않게 한다.
export function voiceSession(options: Options) {
  const controller = new AbortController();
  let finish: () => void = () => {};
  const stopped = new Promise<void>(resolve => { finish = resolve; });
  let started = false;
  async function run() {
    if (started) return;
    started = true;
    let capture: Capture | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const { signal } = controller;
    try {
      options.stage('preparing');
      if (!await options.prepare(signal) || signal.aborted) return;
      capture = options.capture();
      await capture.start();
      if (signal.aborted) return;
      options.stage('recording');
      timer = setTimeout(finish, MAX_SECONDS * 1000);
      await stopped;
      if (signal.aborted) return;
      options.stage('transcribing');
      const uri = await capture.finish();
      if (signal.aborted) return;
      const value = await options.transcribe(uri, signal);
      if (!signal.aborted) options.result(value);
    } catch (e) {
      if (!signal.aborted) options.error(e instanceof Error && /[가-힣]/.test(e.message) ? e.message : '음성 입력에 실패했어요. 다시 녹음해 주세요.');
    } finally {
      clearTimeout(timer);
      try { await capture?.dispose(); } finally { options.stage('idle'); }
    }
  }
  return { run, stop: finish, cancel() { controller.abort(); finish(); } };
}
