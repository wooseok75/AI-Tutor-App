import { memo, useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { WebView } from 'react-native-webview';
import { renderAnswer } from './renderAnswer';

import { answerDocument } from './answerDocument';

export const TutorAnswer = memo(function TutorAnswer({ text, streaming }: { text: string; streaming: boolean }) {
  const web = useRef<WebView<object>>(null);
  const latest = useRef(text);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(26);
  useEffect(() => { latest.current = text; }, [text]);
  useEffect(() => {
    if (ready || failed) return;
    const timer = setTimeout(() => setFailed(true), 8000);
    return () => clearTimeout(timer);
  }, [ready, failed]);
  useEffect(() => {
    if (!ready || failed) return;
    function paint() { web.current?.postMessage(renderAnswer(latest.current)); }
    paint();
    if (streaming) {
      let painted = latest.current;
      const timer = setInterval(() => {
        if (painted !== latest.current) { painted = latest.current; paint(); }
      }, 160);
      return () => clearInterval(timer);
    }
  }, [ready, failed, streaming, streaming ? undefined : text]);
  if (failed) return <Text selectable style={{ color: '#152642', fontSize: 16, lineHeight: 24 }}>{text}</Text>;
  return <WebView<object> ref={web} source={answerDocument} originWhitelist={['*']}
    onShouldStartLoadWithRequest={req => req.url === 'about:blank'}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    javaScriptCanOpenWindowsAutomatically={false} domStorageEnabled={false} mixedContentMode="never"
    scrollEnabled={false} showsVerticalScrollIndicator={false}
    style={{ flex: 0, height, backgroundColor: 'transparent' }} containerStyle={{ flex: 0, height }}
    onMessage={({ nativeEvent }) => {
      if (nativeEvent.data === 'ready') { setReady(true); return; }
      const measured = Number(nativeEvent.data);
      if (Number.isFinite(measured) && measured > 0) setHeight(measured);
    }}
    onError={() => setFailed(true)} onRenderProcessGone={() => setFailed(true)}
    onContentProcessDidTerminate={() => setFailed(true)} />;
});
