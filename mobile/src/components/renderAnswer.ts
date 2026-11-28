import MarkdownIt from 'markdown-it/browser';
import katex from 'katex';

const md = new MarkdownIt({ html: false, breaks: true, linkify: false, maxNesting: 32 });
md.disable(['image', 'link', 'autolink']);
const escape = md.utils.escapeHtml;

// 블록 파서가 빈 줄이나 등호를 문단 경계·제목으로 소비하기 전에 수식을 읽는다.
md.block.ruler.before('blockquote', 'tutor_display', (state, startLine, endLine, silent) => {
  const first = state.bMarks[startLine] + state.tShift[startLine];
  const line = state.src.slice(first, state.eMarks[startLine]);
  const open = line.startsWith('\\[') ? '\\[' : line.startsWith('$$') ? '$$' : '';
  if (!open) return false;
  const close = open === '$$' ? '$$' : '\\]';
  const parts: string[] = [];
  for (let n = startLine; n < endLine; n++) {
    const content = n === startLine ? line.slice(open.length)
      : state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
    for (let i = 0; i < content.length; i++) {
      if (content.startsWith(close, i)) {
        // 같은 줄에 이어지는 설명은 인라인 파서가 처리한다.
        if (content.slice(i + close.length).trim()) return false;
        if (silent) return true;
        parts.push(content.slice(0, i));
        const token = state.push('tutor_math', '', 0);
        token.content = parts.join('\n').trim();
        token.block = true;
        state.line = n + 1;
        return true;
      }
      if (content[i] === '\\') i++;
    }
    parts.push(content);
  }
  if (!silent) {
    const token = state.push('tutor_pending', '', 0);
    token.content = open + parts.join('\n');
    state.line = endLine;
  }
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
md.renderer.rules.tutor_pending = (tokens, i) => '<pre>' + escape(tokens[i].content) + '</pre>';

// Markdown의 코드 토큰은 그대로 두고, 닫는 구분자가 있는 수식만 변환한다.
md.inline.ruler.before('escape', 'tutor_math', (state, silent) => {
  const { src, pos, posMax } = state;
  const open = ['$$', '\\[', '\\(', '$'].find(d => src.startsWith(d, pos));
  if (!open) return false;
  const display = open === '$$' || open === '\\[';
  const close = open === '\\[' ? '\\]' : open === '\\(' ? '\\)' : open;
  const start = pos + open.length;
  let end = start;
  while (end < posMax) {
    if (!display && src[end] === '\n') break;
    if (src.startsWith(close, end)) break;
    end += src[end] === '\\' ? 2 : 1;
  }
  if (open === '$' && !src.startsWith(close, end)) return false;
  const closed = end < posMax && src.startsWith(close, end) && end > start;
  if (!silent) {
    const token = state.push(closed ? 'tutor_math' : 'text', '', 0);
    token.content = closed ? src.slice(start, end) : src.slice(pos, end);
    token.block = display;
  }
  state.pos = closed ? end + close.length : Math.min(end, posMax);
  return true;
});

md.renderer.rules.tutor_math = (tokens, i) => {
  const { content, block } = tokens[i];
  try {
    const math = katex.renderToString(content, {
      output: 'mathml', displayMode: block, trust: false, strict: 'error', throwOnError: true,
      maxExpand: 300, maxSize: 20,
    });
    return '<span class="' + (block ? 'display' : 'inline') + '">' + math + '</span>';
  } catch {
    return '<code>' + escape(content) + '</code>';
  }
};
md.renderer.rules.table_open = () => '<div class="wide"><table>';
md.renderer.rules.table_close = () => '</table></div>';

export function renderAnswer(text: string) {
  try {
    return md.render(text);
  } catch {
    return '<pre>' + escape(text) + '</pre>';
  }
}
