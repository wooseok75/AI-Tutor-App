import { memo, useEffect, useRef, useState } from 'react';
import { renderAnswer } from './renderAnswer';

export const TutorAnswer = memo(function TutorAnswer({ text }: { text: string; streaming: boolean }) {
  const [height, setHeight] = useState(30);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  const html = '<!doctype html><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;">' +
    '<style>html,body{margin:0;overflow:hidden;color:#152642;font:16px/1.55 system-ui;overflow-wrap:anywhere}main{display:flow-root}' +
    'pre,.wide,.display{display:block;overflow-x:auto;max-width:100%} table{min-width:max-content} p{margin:.25em 0}</style>' +
    '<main>' + renderAnswer(text) + '</main>';
  return <iframe title="AI 답변" sandbox="allow-same-origin" srcDoc={html}
    onLoad={event => {
      observer.current?.disconnect();
      const content = event.currentTarget.contentDocument?.querySelector('main');
      if (!content) return;
      const measure = () => setHeight(Math.ceil(content.getBoundingClientRect().height) + 2);
      measure();
      observer.current = new ResizeObserver(measure);
      observer.current.observe(content);
    }}
    style={{ display: 'block', border: 0, width: '100%', height }} />;
});
