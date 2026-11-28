import assert from 'node:assert/strict';
import test from 'node:test';
import { renderAnswer } from '../src/components/renderAnswer.ts';
import { previewAnswer } from '../src/features/renderSample.ts';

test('혼합 답변은 구조화된 Markdown과 MathML을 생성한다', () => {
  const html = renderAnswer(previewAnswer);
  for (const tag of ['strong', 'em', 'h2', 'ol', 'ul', 'table', 'blockquote', 'pre', 'hr',
    'mfrac', 'msup', 'msub', 'msqrt', 'mtable']) assert.ok(html.includes('<' + tag), tag);
  assert.equal((html.match(/<math /g) ?? []).length, 8);
  assert.ok(html.includes('class="wide"'));
});

test('청크 경계마다 렌더링하고 최종 답변과 불완전한 수식을 구분한다', () => {
  for (let i = 1; i < previewAnswer.length; i++) renderAnswer(previewAnswer.slice(0, i));
  for (const [open, close] of [['$', '$'], ['$$', '$$'], ['\\(', '\\)'], ['\\[', '\\]']]) {
    assert.doesNotMatch(renderAnswer(open + '\\frac{1}{2}'), /<math /);
    assert.match(renderAnswer(open + '\\frac{1}{2}' + close), /<mfrac>/);
  }
  assert.doesNotMatch(renderAnswer('~~~js\n$x$\n~~~\n\n`$x$`\n\n\\$5'), /<math /);
  assert.match(renderAnswer('$\\frac{$'), /<code>/);
});

test('답변의 HTML 및 원격 리소스는 활성 콘텐츠로 출력되지 않는다', () => {
  const html = renderAnswer('<script>text</script>\n\n![image](https://example.com/i)\n\n[link](https://example.com)\n\n$\\href{https://example.com}{x}$');
  assert.doesNotMatch(html, /<(?:script|img|a)\b/i);
  assert.match(html, /&lt;script&gt;/);
});

test('기록과 네트워크 조각의 줄바꿈·등호를 Markdown 제목보다 먼저 처리한다', () => {
  const source = String.raw`\[
\iint_D \left(\sqrt{x_1^2}+y\right)\,dx\,dy

=
\int_0^1 \frac{t}{2}\,dt
\]`;
  const chunks = [source.slice(0, 2), source.slice(2, -1), source.slice(-1)];
  const saved = chunks.map(text => JSON.parse(JSON.stringify({text})).text).join('');
  for (let i = 2; i < saved.length; i++) {
    assert.doesNotMatch(renderAnswer(saved.slice(0,i)), /<h1>|<math /);
  }
  const html = renderAnswer(saved);
  assert.match(html, /<mfrac>/);
  assert.match(html, /<msqrt>/);
  assert.match(html, /∬/);
  assert.doesNotMatch(html, /<h1>|<pre>/);
  assert.match(renderAnswer('텍스트 $ x^2 $ 다음'), /<msup>/);
  assert.doesNotMatch(renderAnswer('~~~tex\n'+source+'\n~~~'), /<math /);
});
