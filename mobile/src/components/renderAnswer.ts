import MarkdownIt from 'markdown-it/browser';
import katex from 'katex';

const md = new MarkdownIt({ html: false, breaks: true, linkify: false, maxNesting: 32 });
md.disable(['image', 'link', 'autolink']);
const escape = md.utils.escapeHtml;

// Markdown의 코드 토큰은 그대로 두고, 닫는 구분자가 있는 수식만 변환한다.
md.inline.ruler.before('escape', 'tutor_math', (state, silent) => {
  const { src, pos, posMax } = state;
  const open = ['$$', '\\[', '\\(', '$'].find(d => src.startsWith(d, pos));
  if (!open) return false;
  const display = open === '$$' || open === '\\[';
  const close = open === '\\[' ? '\\]' : open === '\\(' ? '\\)' : open;
  const start = pos + open.length;
  if (open === '$' && /\s/.test(src[start] ?? ' ')) return false;
  let end = start;
  while (end < posMax) {
    if (!display && src[end] === '\n') break;
    if (src.startsWith(close, end) && (open !== '$' || !/\s/.test(src[end - 1]))) break;
    end += src[end] === '\\' ? 2 : 1;
  }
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
