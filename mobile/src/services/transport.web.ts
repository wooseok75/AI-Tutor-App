let token = '';
const base = process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, '') ?? '';

export async function fetch(url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (base && url.startsWith(base + '/') && token) {
    headers.set('Authorization', 'Bearer ' + token);
    if (init?.method === 'POST') headers.set('X-Demo-Request', crypto.randomUUID());
  }
  return globalThis.fetch(url, { ...init, headers });
}

export async function startDemo(code: string) {
  if (!base) throw Error('실제 AI 서버 주소가 설정되지 않았어요.');
  const response = await fetch(base + '/demo/session', {method:'POST', body:code, signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error('체험 코드를 확인하거나 잠시 후 다시 시도해 주세요.');
  const data = await response.json();
  if (typeof data.token !== 'string') throw Error('체험 서버 응답을 확인해 주세요.');
  token = data.token;
  return data.remaining as number;
}
export async function endDemo() {
  try { if(token) await fetch(base + '/demo/end', {method:'POST',signal:AbortSignal.timeout(5000)}); }
  finally { token=''; }
}
export async function lockDemoSolution() {
  if(!token) return;
  const response=await fetch(base+'/demo/lock',{method:'POST',signal:AbortSignal.timeout(5000)});
  if(!response.ok) throw Error('서버에서 풀이 모드를 다시 잠그지 못했어요.');
}
export async function demoUsage() {
  const response=await fetch(base+'/demo/usage',{signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw Error('체험 세션을 다시 시작해 주세요.');
  return (await response.json()).remaining as number;
}
export async function approveDemoSolution(pin:string) {
  const response=await fetch(base+'/demo/solution',{method:'POST',body:pin,signal:AbortSignal.timeout(10000)});
  if(!response.ok) throw Error('서버 풀이 PIN을 확인해 주세요.');
}
