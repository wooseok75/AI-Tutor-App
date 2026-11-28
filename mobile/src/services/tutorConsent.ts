import { Alert } from 'react-native';
import * as SecureStore from 'expo-secure-store';

// 수신자나 전송 범위가 달라지면 버전을 올려 동의를 다시 받는다.
const key = 'tutor.chat.consent';
const scope = 'openai-chat-photo-review-conditional-analysis-v2|' + (process.env.EXPO_PUBLIC_API_BASE_URL ?? '');

export function tutorApproved() {
  return SecureStore.getItem(key) === scope;
}

export function revokeTutorConsent() {
  SecureStore.setItem(key, '', { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}

export async function approveTutor(signal: AbortSignal) {
  if (signal.aborted) return false;
  if (tutorApproved()) return true;
  const agreed = await new Promise<boolean>(resolve => Alert.alert('AI 과외 이용 안내',
    '질문, 첨부한 사진과 최근 대화를 과외 서버를 통해 OpenAI로 보내요. 풀이 모드는 답변 생성 1회, AI 과외 모드는 답변 생성과 공개 전 검토로 최대 2회 비용이 들어요. 검토에도 같은 질문·사진·최근 대화와 답변 초안을 보내요. 풀이 시도가 있는 경우 최근 대화 텍스트 분석에 최대 1회 추가 비용이 들어요. 이름이나 학교 등 개인정보는 가려 주세요. 마이페이지에서 동의를 철회할 수 있어요.',
    [{ text: '취소', style: 'cancel', onPress: () => resolve(false) },
     { text: '동의하고 전송', onPress: () => resolve(true) }],
    { cancelable: true, onDismiss: () => resolve(false) }));
  if (!agreed || signal.aborted) return false;
  SecureStore.setItem(key, scope, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  return true;
}
