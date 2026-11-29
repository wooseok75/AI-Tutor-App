import { memo, useState } from 'react';
import { renderAnswer } from './renderAnswer';

export const TutorAnswer = memo(function TutorAnswer({ text }: { text: string; streaming: boolean }) {
  const [height, setHeight] = useState(30);
  const html = '<!doctype html><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;">' +
    '<style>body{margin:0;color:#152642;font:16px/1.55 system-ui;overflow-wrap:anywhere}' +
    'pre,.wide,.display{display:block;overflow:auto;max-width:100%} table{min-width:max-content} p{margin:.25em 0}</style>' +
    renderAnswer(text);
  return <iframe title="AI 답변" sandbox="allow-same-origin" srcDoc={html}
    onLoad={event => setHeight(event.currentTarget.contentDocument?.body.scrollHeight ?? 64)}
    style={{ display: 'block', border: 0, width: '100%', height: height + 4 }} />;
});
