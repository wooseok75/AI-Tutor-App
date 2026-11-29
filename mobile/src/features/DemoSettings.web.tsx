import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { approveDemoSolution, demoUsage, endDemo, startDemo } from '../services/transport.web';

export function DemoSettings({offline,change}:{offline:boolean;change(value:boolean):void}){
  const [code,setCode]=useState('');
  const [pin,setPin]=useState('');
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  async function run(task:()=>Promise<string>){
    if(busy)return;
    setBusy(true);
    try{setStatus(await task());}
    catch(error){setStatus(error instanceof Error?error.message:'체험 서버에 연결해 주세요.');}
    finally{setBusy(false);}
  }
  return <View style={{gap:10,padding:16,backgroundColor:'#f2f5ff',borderRadius:16}}>
    <Text accessibilityRole="header">발표용 AI 체험</Text>
    <Text>모의 체험은 무료예요. 학습 기록은 이 브라우저에만 저장돼요. 브라우저 데이터를 지우면 기록이 사라져요.</Text>
    <Text>예시 문제를 사용하고 개인정보가 담긴 사진이나 녹음은 제출하지 마세요.</Text>
    {offline ? <>
      <TextInput accessibilityLabel="체험 접속 코드" placeholder="체험 접속 코드" value={code} onChangeText={setCode}
        secureTextEntry autoComplete="off" maxLength={128}/>
      <Pressable accessibilityRole="button" disabled={busy || !code.trim()} onPress={()=>void run(async()=>{
        try{const units=await startDemo(code.trim());change(false);return '남은 호출 단위 '+units;}
        finally{setCode('');}
      })}><Text>실제 AI 체험 시작</Text></Pressable>
    </> : <>
      <Pressable accessibilityRole="button" disabled={busy} onPress={()=>void run(async()=> '남은 호출 단위 '+await demoUsage())}><Text>남은 사용량 확인</Text></Pressable>
      <Text>과외 답변은 2단위, 전사·분석·출제·채점은 각각 1단위예요.</Text>
      <TextInput accessibilityLabel="서버 풀이 PIN" placeholder="서버 풀이 PIN" value={pin} onChangeText={setPin} secureTextEntry inputMode="numeric" autoComplete="off" maxLength={6}/>
      <Pressable accessibilityRole="button" disabled={busy || pin.length!==6} onPress={()=>void run(async()=>{
        try{await approveDemoSolution(pin);return '이 체험 세션에서 풀이가 승인됐어요.';}
        finally{setPin('');}
      })}><Text>서버 풀이 승인</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={()=>void run(async()=>{try{await endDemo();}finally{change(true);}return '무료 모의 체험으로 돌아왔어요.';})}><Text>실제 AI 체험 종료</Text></Pressable>
    </>}
    {!!status && <Text accessibilityLiveRegion="polite">{status}</Text>}
  </View>;
}
