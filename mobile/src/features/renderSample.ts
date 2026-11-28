export const previewQuestion = '수식 예시';
export const previewAnswer = [
  '## 미적분과 행렬',
  '**핵심 개념**을 확인하고 *직접 계산*해 보세요.',
  '> 도함수의 값은 그 점에서의 순간변화율이에요.',
  '1. 함수 $f(x)=x^2$를 정해요.\n2. 차분몫의 극한을 구해요.',
  '\\[\\frac{df}{dx}=\\lim_{h\\to0}\\frac{(x+h)^2-x^2}{h}=2x\\]',
  '- 제곱근과 첨자: \\(r_n=\\sqrt{n^2+1}\\)\n- 합: $\\sum_{k=1}^{n}k=\\frac{n(n+1)}{2}$',
  '\\[\n\\iint_{[0,1]^2} x^2\\,dA\n\n=\n\\int_0^1\\!\\left(\\int_0^1 x^2\\,dx\\right)dy=\\frac{1}{3}\n\\]',
  '---',
  '### 연립방정식을 행렬로 표현하기',
  '\\[\\begin{cases}2x+y=5\\\\x-y=1\\end{cases}\\qquad\\begin{pmatrix}2&1\\\\1&-1\\end{pmatrix}\\begin{pmatrix}x\\\\y\\end{pmatrix}=\\begin{pmatrix}5\\\\1\\end{pmatrix}\\]',
  '| 연산 | 수식 | 계산 결과 | 확인 방법 |\n|---|---|---|---|\n| 미분 | $f\\prime(2)$ | 4 | 도함수에 2 대입 |\n| 적분 | $\\int_0^1 x^2 dx$ | 1/3 | 원시함수의 양 끝값 비교 |',
  '~~~python\n# x²의 도함수 값\nprint(2 * 2)\n~~~',
].join('\n\n');
