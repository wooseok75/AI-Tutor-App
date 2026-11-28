import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

type RecordV1 = { version: 1; salt: string; verifier: string; locked: boolean; failures: number; until: number };
export type PolicyView = { registered: boolean; locked: boolean };
export type Action = 'register' | 'change' | 'lock' | 'unlock';
type Storage = { read(): Promise<string | null>; write(value: string): Promise<void> };
const pinFormat = /^[0-9]{6}$/;
const delay = 5 * 60_000;
export class PinError extends Error {}

// 손상되거나 알 수 없는 버전의 설정을 미등록 상태로 해석하지 않는다.
function decode(raw: string | null): RecordV1 | null {
  if (raw === null) return null;
  const r = JSON.parse(raw);
  if (r?.version !== 1 || typeof r.salt !== 'string' || !/^[a-f0-9]{32}$/.test(r.salt)
    || typeof r.verifier !== 'string' || !/^[a-f0-9]{64}$/.test(r.verifier)
    || typeof r.locked !== 'boolean' || !Number.isInteger(r.failures) || r.failures < 0 || r.failures > 5
    || !Number.isSafeInteger(r.until) || r.until < 0 || (r.failures === 5) !== (r.until > 0)) throw new Error('Invalid policy');
  return r;
}
async function derive(pin: string, salt: string) {
  return bytesToHex(await scryptAsync(pin, hexToBytes(salt), { N: 16384, r: 8, p: 1, dkLen: 32 }));
}
function view(record: RecordV1 | null): PolicyView {
  return { registered: record !== null, locked: record?.locked ?? false };
}

// 저장·인증 경계를 분리해 향후 서버 정책으로 교체할 수 있게 한다.
export function createPolicy(storage: Storage, saltBytes: () => Uint8Array, now = Date.now) {
  let busy = false;
  const save = (record: RecordV1) => storage.write(JSON.stringify(record));
  return {
    async load() { return view(decode(await storage.read())); },
    async apply(action: Action, current: string, next: string): Promise<PolicyView> {
      if (busy) throw new PinError('인증을 처리하고 있어요.');
      busy = true;
      try {
        let r = decode(await storage.read());
        const newPin = action === 'register' || action === 'change';
        if (newPin && !pinFormat.test(next)) throw new PinError('새 PIN은 숫자 6자리로 입력해 주세요.');
        if (action === 'register' && r) throw new PinError('이미 등록된 PIN이 있어요.');
        if (action !== 'register') {
          if (!r || !pinFormat.test(current)) throw new PinError('현재 PIN 6자리를 입력해 주세요.');
          const time = now();
          if (r.until > time) throw new PinError(`잠시 후 다시 시도해 주세요. 남은 시간은 약 ${Math.ceil((r.until - time) / 1000)}초예요.`);
          const failures = (r.until ? 0 : r.failures) + 1;
          // 인증 도중 앱이 닫혀도 시도 횟수가 복구되지 않도록 먼저 기록한다.
          await save({ ...r, failures, until: failures === 5 ? time + delay : 0 });
          if (await derive(current, r.salt) !== r.verifier) {
            throw new PinError(failures === 5 ? '5회 틀렸어요. 5분 후 다시 시도해 주세요.' : `PIN이 일치하지 않아요. 남은 시도는 ${5 - failures}회예요.`);
          }
        }
        if (newPin) {
          const salt = bytesToHex(saltBytes());
          r = { version: 1, salt, verifier: await derive(next, salt), locked: r?.locked ?? false, failures: 0, until: 0 };
        }
        if (!r) throw new Error('Missing policy');
        const result = { ...r, failures: 0, until: 0, locked: action === 'lock' || (action !== 'unlock' && r.locked) };
        await save(result);
        return view(result);
      } finally { busy = false; }
    },
  };
}
