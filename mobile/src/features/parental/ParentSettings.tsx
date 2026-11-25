import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { color } from '../../components/ui';
import { PinError, type Action, type PolicyView } from './policy';

type Props = {
  policy: PolicyView | null;
  failed: boolean;
  reload(): void;
  submit(action: Action, current: string, next: string): Promise<void>;
};
const labels: Record<Action, string> = {
  register: 'PIN 등록', change: 'PIN 변경', lock: '풀이 모드 잠금', unlock: '풀이 모드 잠금 해제',
};
function Button({ title, press, disabled }: { title: string; press(): void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={press} style={s.button}>
    <Text style={s.action}>{title}</Text></Pressable>;
}
function PinField({ label, value, change }: { label: string; value: string; change(v: string): void }) {
  return <View><Text style={s.body}>{label}</Text><TextInput accessibilityLabel={label} secureTextEntry
    keyboardType="number-pad" autoComplete="off" importantForAutofill="no" autoCorrect={false} maxLength={6}
    value={value} onChangeText={v => change(v.replace(/[^0-9]/g, ''))} style={s.input} /></View>;
}
export function ParentSettings({ policy, failed, reload, submit }: Props) {
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  function select(value: Action | null) {
    setCurrent(''); setNext(''); setConfirm(''); setMessage(''); setAction(value);
  }
  async function save() {
    if (!action || busy) return;
    if ((action === 'register' || action === 'change') && next !== confirm) {
      setMessage('새 PIN과 확인 입력이 일치하지 않아요.'); return;
    }
    Keyboard.dismiss(); setBusy(true);
    try {
      await submit(action, current, next);
      select(null); setMessage('설정을 저장했어요.');
    } catch (err) {
      setCurrent(''); setMessage(err instanceof PinError ? err.message : '기기 보안 저장소를 확인한 뒤 다시 시도해 주세요.');
    } finally { setBusy(false); }
  }
  return <View style={s.card}>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} disabled={busy}
      onPress={() => { select(null); setOpen(!open); }}><Text style={s.title}>학부모 설정 {open ? '⌃' : '⌄'}</Text></Pressable>
    {open && <>
      <Text style={s.body}>{!policy ? (failed ? '잠금 정보를 읽지 못해 풀이 모드를 제한했어요.' : '잠금 설정 확인 중…')
        : !policy.registered ? '보호자가 이 기기에서 사용할 숫자 6자리 PIN을 등록해 주세요.'
        : policy.locked ? '풀이 모드가 잠겨 있어요.' : '풀이 모드를 사용할 수 있어요.'}</Text>
      {failed && <Button title="설정 다시 읽기" press={reload} />}
      {policy && !action && (policy.registered ? <>
        <Button title={labels[policy.locked ? 'unlock' : 'lock']} press={() => select(policy.locked ? 'unlock' : 'lock')} />
        <Button title={labels.change} press={() => select('change')} /></> :
        <Button title={labels.register} press={() => select('register')} />)}
      {policy && action && <>
        {action !== 'register' && <PinField label="현재 PIN" value={current} change={setCurrent} />}
        {(action === 'change' || action === 'register') && <>
          <PinField label="새 PIN" value={next} change={setNext} />
          <PinField label="새 PIN 확인" value={confirm} change={setConfirm} /></>}
        <Button title={busy ? '확인 중…' : labels[action]} disabled={busy} press={save} />
        <Button title="취소" disabled={busy} press={() => select(null)} />
      </>}
      {!!message && <Text accessibilityLiveRegion="polite" style={s.body}>{message}</Text>}
    </>}
  </View>;
}
const s = StyleSheet.create({
  card: { padding: 20, gap: 12, backgroundColor: color.pale, borderRadius: 20 },
  title: { fontSize: 19, fontWeight: '700', color: color.ink }, body: { color: color.muted, lineHeight: 22 },
  button: { paddingVertical: 11 }, action: { color: color.blue, fontWeight: '700' },
  input: { marginTop: 5, padding: 12, borderRadius: 12, backgroundColor: 'white', color: color.ink, fontSize: 18 },
});
