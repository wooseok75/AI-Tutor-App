export type Mode = '풀이' | '힌트';
// 과외의 전송 값은 기존 서버와 호환되는 '힌트'로 유지한다.
export function permittedMode(requested: Mode, canSolve: boolean): Mode {
  return canSolve ? requested : '힌트';
}
export type Message = { id: number; role: 'user' | 'tutor'; text: string; photo?: import('./photoPolicy').Photo };
export const sampleQuestion = '2x + 3 = 11에서 x의 값은?';
export const exampleQuestions = [sampleQuestion, '영어에서 주어와 동사는 어떻게 찾나요?'];

// 정해진 연습 문제만 응답하여 모의 답변의 범위를 명확히 한다.
export function replyTo(text: string, sample: boolean, mode: Mode) {
  if (sample || text.trim() === sampleQuestion) {
    return mode === '힌트' ? '등식은 양변에 같은 연산을 해도 성립해요. 먼저 양변에서 3을 빼면 어떤 식이 남을까요?' : '양변에 같은 연산을 하면 등식이 유지돼요.\n\n① 양변에서 3을 빼면 2x = 8이에요.\n② 양변을 2로 나누면 x = 4예요.\n③ 원래 식에 넣으면 2 × 4 + 3 = 11이므로 맞아요.';
  }
  if (text.trim() === exampleQuestions[1]) {
    return mode === '힌트' ? '“Birds fly.”에서 누가 행동하나요? 그 행동을 나타내는 낱말도 찾아보세요.' : '“Birds fly.”를 예로 볼게요.\n\n① 무엇이 나는지 물으면 Birds가 남아요. 이 말이 주어예요.\n② 주어가 하는 동작을 나타내는 fly가 동사예요.';
  }
  return mode === '힌트' ? '연습용 힌트예요. 질문에서 이미 알고 있는 내용과 알아내고 싶은 내용을 하나씩 골라 볼까요?' : '질문을 받았어요. 지금은 모의 대화예요. 홈의 연습 문제를 선택하면 핵심 개념부터 풀이까지 확인할 수 있어요.';
}
