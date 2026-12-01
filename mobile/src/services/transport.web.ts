const base = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '') ?? '';

const storageKey = 'tutor.demo.session.v1:' + base;
const expired = '실제 AI 체험 시간이 끝났어요. 마이페이지에서 코드를 다시 입력해 주세요.';
type DemoSession = { token: string; expires: number };
let session: DemoSession | null = null;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  if (base && typeof saved?.token === 'string' && Number.isFinite(saved.expires)) session = saved;
} catch { /* 저장소를 사용할 수 없어도 현재 탭에서 체험할 수 있다. */ }

export function hasDemoSession() { return session !== null; }

function remember(value: DemoSession | null) {
  session = value;
  try {
    if (value) localStorage.setItem(storageKey, JSON.stringify(value));
    else localStorage.removeItem(storageKey);
  } catch { /* 현재 탭의 인증 상태는 유지한다. */ }
}

export async function restoreDemo() {
  const saved = session;
  if (!saved) return;
  try { await demoUsage(); }
  catch (error) {
    if (session === saved) throw error;
  }
}

export async function fetch(url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (base && url.startsWith(base + '/') && session) {
    if (session.expires * 1000 <= Date.now()) throw Error(expired);
    headers.set('Authorization', 'Bearer ' + session.token);
    if (init?.method === 'POST') headers.set('X-Demo-Request', crypto.randomUUID());
  }
  return globalThis.fetch(url, { ...init, headers });
}

export async function startDemo(code: string) {
  if (!base) throw Error('실제 AI 서버 주소가 설정되지 않았어요.');
  // 서버가 절전에서 깨어났고 실제 체험이 열린 것을 확인한 뒤에만 접속 코드를 보낸다.
  const status = await fetch(base + '/demo/status', { signal: AbortSignal.timeout(75000) });
  if (!status.ok || (await status.json()).live !== true)
    throw Error('실제 AI 체험이 닫혀 있어요. 무료 모의 체험은 이용할 수 있어요.');
  const response = await fetch(base + '/demo/session', {method:'POST', body:code, signal:AbortSignal.timeout(15000)});
  if (response.status === 503) throw Error('실제 AI 체험이 닫혀 있어요. 무료 모의 체험은 이용할 수 있어요.');
  if (response.status === 429) throw Error('체험 요청 한도에 도달했어요.');
  if (!response.ok) throw Error('체험 코드가 올바르지 않거나 만료됐어요.');
  const data = await response.json();
  if (typeof data.token !== 'string' || !Number.isFinite(data.expires) || data.expires * 1000 <= Date.now()) throw Error('체험 서버 응답을 확인해 주세요.');
  remember({ token: data.token, expires: data.expires });
  return data.remaining as number;
}
export async function endDemo() {
  try { if(session && session.expires * 1000 > Date.now()) await fetch(base + '/demo/end', {method:'POST',signal:AbortSignal.timeout(5000)}); }
  finally { remember(null); }
}
export async function lockDemoSolution() {
  if(!session) return;
  const response=await fetch(base+'/demo/lock',{method:'POST',signal:AbortSignal.timeout(5000)});
  if(!response.ok) throw Error('서버에서 풀이 모드를 다시 잠그지 못했어요.');
}
export async function demoUsage() {
  const response=await fetch(base+'/demo/usage',{signal:AbortSignal.timeout(10000)});
  if(response.status===401) throw Error(expired);
  if(!response.ok) throw Error('실제 AI 체험 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.');
  return (await response.json()).remaining as number;
}
export async function approveDemoSolution(pin:string) {
  const response=await fetch(base+'/demo/solution',{method:'POST',body:pin,signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw Error('서버 풀이 PIN을 확인해 주세요.');
}
