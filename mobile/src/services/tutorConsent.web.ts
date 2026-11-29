const key='tutor.web.consent.v1|' + (process.env.EXPO_PUBLIC_API_BASE_URL ?? '');

export function tutorApproved(){return sessionStorage.getItem(key)==='yes';}
export function revokeTutorConsent(){sessionStorage.removeItem(key);}
export async function approveTutor(signal:AbortSignal){
  if(signal.aborted) return false;
  if(tutorApproved()) return true;
  const agree=window.confirm('AI 체험에서는 질문·사진·대화와 과외 검토 초안이 OpenAI로 전송돼요. 풀이가 있으면 분석을 추가할 수 있어요. 이름이나 학교 등 개인정보는 보내지 마세요. 동의할까요?');
  if(!agree || signal.aborted) return false;
  sessionStorage.setItem(key,'yes');
  return true;
}
