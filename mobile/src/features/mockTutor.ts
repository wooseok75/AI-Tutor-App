export type Mode = '풀이' | '힌트';
// 과외의 전송 값은 기존 서버와 호환되는 '힌트'로 유지한다.
export function permittedMode(requested: Mode, canSolve: boolean): Mode {
  return canSolve ? requested : '힌트';
}
export type Message = { id: number; role: 'user' | 'tutor'; text: string; photo?: import('./photoPolicy').Photo; inputs?: ('text' | 'image' | 'voice')[];
  status?: 'pending' | 'complete' | 'failed' | 'cancelled'; mode?: Mode; offline?:boolean; missingPhoto?:boolean; created?:number };
export const sampleQuestion = '2x + 3 = 11에서 x의 값은?';
export const exampleQuestions = [sampleQuestion, '영어에서 주어와 동사는 어떻게 찾나요?'];

// 정해진 연습 문제만 응답하여 모의 답변의 범위를 명확히 한다.
export function replyTo(text: string, sample: boolean, mode: Mode, previous: string[] = [], photo = false) {
  if (mode === '힌트') {
    const compact = text.replace(/\s/g, '');
    if (text.includes('시험 중')) return '시험이 끝난 뒤 함께 복습해요. 지금은 알고 있는 정의를 떠올려 보세요.';
    if (/정답만|전체\s*풀이|답만/.test(text)) return '먼저 직접 시도한 부분을 살펴볼게요. 어디까지 풀었나요?';
    if (text.includes('비율판정법')) return '연속된 두 항의 절댓값 비율의 극한을 살펴봐요. 1보다 작으면 절대수렴하고, 1보다 크면 발산해요. 1이면 다른 방법이 필요해요.';
    if (text.includes('절대수렴')) return '먼저 일반항에 절댓값을 취해 보세요. 부호가 바뀌는 부분은 어떻게 될까요?';
    if (previous.some(s=>s.includes('절대수렴'))){
      if (/^n(?:³|\^3)\/5\^?n/.test(compact)) return '부호를 없앤 식이 맞아요. 이제 연속된 두 항의 비율을 살펴볼까요?';
      if (/모르겠/.test(text)) return '비율판정법에서는 다음 항과 지금 항을 비교해요. 지금 식의 n을 n+1로 바꾸면 다음 항이 어떻게 될까요?';
    }
    if (compact === '1/2+1/3=2/5') {
      return previous.some(s => s.replace(/\s/g, '') === compact)
        ? '종이를 여섯 칸으로 나눠 볼게요. 반 장은 몇 칸일까요?'
        : '두 양을 더하려는 방향은 맞아요. 분모를 더하면 조각의 크기가 바뀌어요. 통분해서 같은 크기의 조각으로 만들어 볼까요?';
    }
    if (text.includes('통분')) return '통분은 분수의 크기를 유지하면서 분모를 맞추는 일이에요. 예를 들어 $1/2=3/6$이에요.';
    if (compact.includes('1/2+1/3')) return '분모가 다르면 조각의 크기가 달라요. 통분하려면 2와 3의 공배수가 필요해요. 가장 작은 공배수를 찾아볼까요?';
    if (/모르겠/.test(text) && previous.some(s=>s.replace(/\s/g,'').includes('1/2+1/3')))
      return '2의 배수를 2, 4, 6처럼 적어 볼게요. 그중에서 3으로도 나누어떨어지는 수를 찾아볼까요?';
    if (/2x(?:\^2|²)-4x\+2=0/.test(compact))
      return '계수 2, -4, 2가 모두 2의 배수예요. 식을 간단하게 하려면 양변을 2로 나눠 보세요. 왼쪽 첫 항은 어떻게 바뀔까요?';
    if (photo) return '모의 모드에서는 사진의 글자나 도형을 판독할 수 없어요. 수식이나 좌표를 질문에 함께 적어 주세요.';
    if (previous.some(s => s.replace(/\s/g, '').includes('2x+3=11'))) {
      if (compact === 'x=4' || compact === '4') return '맞아요. $2\\times4+3=11$이에요. 양변에서 3을 빼고 2로 나눴어요. 양쪽에 같은 연산을 한 것이 핵심이에요.';
      if (compact === '2x=8') return '양변에서 3을 빼는 단계가 맞아요. 양변을 무엇으로 나누면 x만 남을까요?';
      if (compact === '2x=14') return 'x항을 남기려는 방향은 맞아요. 왼쪽에서 3을 뺐다면 오른쪽에서도 빼야 해요.';
    }
  }
  if (photo && mode === '풀이') return '**모의 사진 답변** · 실제 분석에서는 조건과 수식을 읽고 풀이를 설명해요.';
  if (sample || text.trim() === sampleQuestion) {
    return mode === '힌트' ? '등식은 양변에 같은 연산을 해도 성립해요. 먼저 양변에서 3을 빼면 어떤 식이 남을까요?' : '양변에 같은 연산을 하면 등식이 유지돼요.\n\n① 양변에서 3을 빼면 2x = 8이에요.\n② 양변을 2로 나누면 x = 4예요.\n③ 원래 식에 넣으면 2 × 4 + 3 = 11이므로 맞아요.';
  }
  if (text.trim() === exampleQuestions[1]) {
    return mode === '힌트' ? '“Birds fly.”에서 누가 행동하나요? 그 행동을 나타내는 낱말도 찾아보세요.' : '“Birds fly.”를 예로 볼게요.\n\n① 무엇이 나는지 물으면 Birds가 남아요. 이 말이 주어예요.\n② 주어가 하는 동작을 나타내는 fly가 동사예요.';
  }
  return mode === '힌트' ? '연습용 힌트예요. 질문에서 이미 알고 있는 내용과 알아내고 싶은 내용을 하나씩 골라 볼까요?' : '질문을 받았어요. 지금은 모의 대화예요. 홈의 연습 문제를 선택하면 핵심 개념부터 풀이까지 확인할 수 있어요.';
}
