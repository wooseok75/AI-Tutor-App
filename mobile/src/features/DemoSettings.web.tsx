import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { color } from '../components/ui';
import { approveDemoSolution, demoUsage, endDemo, startDemo } from '../services/transport.web';

const realAiConfigured = Boolean(process.env.EXPO_PUBLIC_API_BASE_URL?.trim());

export function DemoSettings({ offline, change, startChat }: {
  offline: boolean; change(value: boolean): void; startChat(): void;
}) {
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState('');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function run(task: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setStatus('');
    try { await task(); }
    catch (error) {
      setStatus(error instanceof Error && /[가-힣]/.test(error.message)
        ? error.message : '체험 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function activate() {
    const value = code.trim();
    if (!value) return;
    void run(async () => {
      const units = await startDemo(value);
      setCode('');
      setRemaining(units);
      setDetails(false);
      change(false);
    });
  }

  function finish() {
    void run(async () => {
      try { await endDemo(); }
      catch { /* 만료된 세션도 이 브라우저에서 종료한다. */ }
      finally {
        setDetails(false);
        setRemaining(null);
        change(true);
      }
    });
  }

  return <View style={s.card}>
    {!realAiConfigured || offline ? <>
      <Text accessibilityRole="header" style={s.title}>AI 체험</Text>
      {realAiConfigured ? <>
        <Text style={s.body}>체험 코드를 입력하면 실제 AI를 이용할 수 있어요.</Text>
        <TextInput accessibilityLabel="체험 접속 코드" placeholder="체험 접속 코드" placeholderTextColor={color.muted}
          style={s.input} value={code} onChangeText={setCode} onSubmitEditing={activate}
          editable={!busy} secureTextEntry autoComplete="off" autoCapitalize="none" autoCorrect={false}
          returnKeyType="go" maxLength={128} />
        <Pressable accessibilityRole="button" disabled={busy || !code.trim()} onPress={activate}
          style={[s.primary, (busy || !code.trim()) && s.disabled]}>
          <Text style={s.primaryText}>{busy ? '확인 중…' : '활성화'}</Text>
        </Pressable>
      </> : <Text style={s.body}>이 발표 사이트는 무료 모의 체험을 제공해요.</Text>}
    </> : <>
      <View style={s.heading}>
        <Text accessible={false} style={s.check}>✓</Text>
        <Text accessibilityRole="header" style={s.title}>실제 AI 이용 가능</Text>
      </View>
      <Text style={s.body}>AI 과외를 시작해 보세요.</Text>
      <Pressable accessibilityRole="button" disabled={busy} onPress={startChat} style={s.primary}>
        <Text style={s.primaryText}>AI 과외 시작하기</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={finish} style={s.secondary}>
        <Text style={s.secondaryText}>체험 종료</Text>
      </Pressable>
    </>}
    {!!status && <Text accessibilityLiveRegion="polite" accessibilityRole="alert" style={s.body}>{status}</Text>}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: details }} onPress={() => setDetails(!details)}
      style={s.secondary}>
      <Text style={s.secondaryText}>{details ? '상세 안내 접기' : '상세 안내'}</Text>
    </Pressable>
    {details && <>
      <Text style={s.body}>학습 기록은 이 브라우저에 저장돼요. 브라우저 데이터를 지우거나 다른 기기에서 접속하면 이전 기록을 불러올 수 없어요.</Text>
      <Text style={s.body}>질문을 보내기 전에 이름, 학교, 얼굴 등 개인정보를 가려 주세요. 웹 PIN은 이 브라우저의 풀이 설정이며 저장소를 수정할 수 있는 사람에게는 잠금을 강제할 수 없어요.</Text>
      {!offline && <>
        <Text style={s.body}>{remaining === null ? '' : '남은 호출 단위 ' + remaining + ' · '}과외 답변은 2단위, 분석·출제·채점은 각각 1단위예요. 출제 검산에 실패해 한 번 더 만들면 1단위가 추가돼요.</Text>
        <Pressable accessibilityRole="button" disabled={busy} style={s.secondary}
          onPress={() => void run(async () => { setRemaining(await demoUsage()); })}>
          <Text style={s.secondaryText}>남은 사용량 확인</Text>
        </Pressable>
        <TextInput accessibilityLabel="서버 풀이 PIN" placeholder="서버 풀이 PIN" placeholderTextColor={color.muted}
          style={s.input} value={pin} onChangeText={setPin} secureTextEntry inputMode="numeric" autoComplete="off" maxLength={6} />
        <Pressable accessibilityRole="button" disabled={busy || pin.length !== 6} style={s.secondary}
          onPress={() => void run(async () => {
            try { await approveDemoSolution(pin); setStatus('이 체험 세션에서 풀이가 승인됐어요.'); }
            finally { setPin(''); }
          })}>
          <Text style={[s.secondaryText, pin.length !== 6 && s.disabled]}>서버 풀이 승인</Text>
        </Pressable>
      </>}
    </>}
  </View>;
}

const s = StyleSheet.create({
  card: { gap: 10, padding: 16, backgroundColor: color.pale, borderRadius: 16 },
  title: { color: color.ink, fontSize: 20, fontWeight: '800' },
  body: { color: color.muted, fontSize: 14, lineHeight: 21 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  check: { color: '#147548', fontSize: 22, fontWeight: '800' },
  input: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16,
    color: color.ink, backgroundColor: color.paper, borderWidth: 1, borderColor: color.muted, borderRadius: 12 },
  primary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: color.blue, borderRadius: 12 },
  primaryText: { color: color.paper, fontWeight: '700' },
  secondary: { alignSelf: 'flex-start', justifyContent: 'center', minHeight: 44 },
  secondaryText: { color: color.blue, fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.55 },
});
