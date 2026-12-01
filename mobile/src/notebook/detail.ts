import { Alert, Platform } from 'react-native';
import { fetch } from '../services/transport';
import { restore } from '../history/store';
import { asPassages, mockPicks, noteContext, revision, selectPacket, type Note, type Picked } from './model';
import { cache, listNotes } from './store';

const running = new Set<string>();
function approve() {
  if (Platform?.OS==='web') return Promise.resolve(window.confirm('유료 상세 분석\n\n선택한 질문과 답변을 OpenAI에 보내면 분석 비용이 발생해요. 이번 요청을 보낼까요?'));
  return new Promise<boolean>(resolve => Alert.alert('유료 상세 분석', '선별한 대화 텍스트와 개념을 OpenAI에 보내면 분석 비용이 발생해요. 이번 요청을 보낼까요?', [
    { text:'취소', style:'cancel', onPress:()=>resolve(false) }, { text:'동의하고 분석', onPress:()=>resolve(true) },
  ], {cancelable:true,onDismiss:()=>resolve(false)}));
}
// 저장·열람 경로와 분리한다. 사용자 요청 직전에 DB를 다시 읽어 중복 과금을 막는다.
export async function analyzeNote(note:Note, offline:boolean, fail:boolean) {
  if (running.has(note.id)) return;
  running.add(note.id);
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),60000);
  try {
    const current = listNotes().find(n=>n.id===note.id);
    if (!current) return;
    const saved = restore(note.session);
    const {messages,analyses} = noteContext(current,saved.messages,saved.analyses);
    const version = revision(messages);
    if (version===current.revision || messages.some(m=>m.status==='pending')) return;
    const packet = selectPacket(messages,analyses);
    if (!packet.sources.length) throw new Error('분석할 대화가 아직 없어요.');
    let picks:Picked[];
    if (offline || messages.some(m=>m.offline)) {
      if (fail) throw new Error('모의 상세 분석에 실패했어요.');
      picks=mockPicks(packet);
    } else {
      const base=process.env.EXPO_PUBLIC_API_BASE_URL?.trim().replace(/\/$/,'');
      if (!base) throw new Error('서버 주소를 확인해 주세요.');
      const config=await fetch(base+'/chat/config',{signal:controller.signal});
      if (!config.ok) throw new Error('서버 모드를 확인하지 못했어요.');
      const {paid}=await config.json();
      if (typeof paid!=='boolean') throw new Error('서버 모드를 확인하지 못했어요.');
      if (paid && !await approve()) return;
      const r=await fetch(base+'/notebook/detail',{method:'POST',signal:controller.signal,headers:{
        'Content-Type':'application/json','X-Tutor-Approved':paid?'yes':'no'},body:JSON.stringify(packet)});
      if (!r.ok) throw new Error('상세 분석에 실패했어요.');
      picks=(await r.json()).picks;
    }
    const latestSaved=restore(note.session);
    const latest=noteContext(current,latestSaved.messages,latestSaved.analyses).messages;
    if (latest.length!==messages.length || messages.some((m,i)=>latest[i]?.text!==m.text || latest[i]?.status!==m.status)) return;
    cache(note.id,messages.at(-1)!.id,version,asPassages(picks,packet,messages));
  } finally { clearTimeout(timer); running.delete(note.id); }
}
