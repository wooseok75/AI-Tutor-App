// 외부 예외에는 파일 경로·URL·응답 본문이 들어갈 수 있어 허용된 원인 문구만 기록한다.
export function voiceFailure(step: string, fn: string, hint: string, cause?: unknown, status?: number) {
  const raw = cause instanceof Error ? cause.message : '';
  const reason = raw.match(/Network request failed|Failed to fetch|Failed to connect|timed? out|ECONNREFUSED|ENETUNREACH|permission denied|not allowed|already prepared|not prepared|recorder is not ready|recording failed|invalid audio mode|aborted/i)?.[0];
  const kind = cause instanceof TypeError ? 'TypeError' : cause instanceof SyntaxError ? 'SyntaxError' : undefined;
  const detail = [status && `HTTP ${status}`, kind, reason].filter(Boolean).join(', ');
  const message = `${step} · ${hint}${detail ? ` (${detail})` : ''}`;
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn(`[STT] ${fn} | ${message}`);
  return new Error(message);
}
