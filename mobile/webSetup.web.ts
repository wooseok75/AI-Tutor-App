import { openDatabaseAsync } from 'expo-sqlite';
import { Alert } from 'react-native';


Alert.alert = (title, message, buttons, options) => {
  const choices = buttons?.filter(button => button.style !== 'cancel' && button.text) ?? [];
  const cancel = buttons?.find(button => button.style === 'cancel');
  const description = [title, message].filter(Boolean).join('\n\n');
  for (const button of choices) {
    if (window.confirm(description + '\n\n' + button.text)) {
      button.onPress?.();
      return;
    }
  }
  if (!choices.length && !cancel) window.alert(description);
  if (cancel) cancel.onPress?.();
  else options?.onDismiss?.();
};

export async function setup() {
  document.documentElement.lang = 'ko';
  const root=document.getElementById('root');
  const viewport=window.visualViewport;
  if(root && viewport){
    const fit=()=>{root.style.height=viewport.height+'px';};
    viewport.addEventListener('resize',fit);
    fit();
  }
  if (!crossOriginIsolated) throw Error('웹 저장소에 COOP/COEP 헤더가 필요해요.');
  // WASM 작업자가 준비된 뒤 기존 동기 저장소를 연다.
  const db = await openDatabaseAsync('learning.db');
  await db.closeAsync();
}
