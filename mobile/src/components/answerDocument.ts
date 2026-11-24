// 문서와 스크립트는 고정한다. 답변은 Markdown 파서가 만든 마크업만 메시지로 전달한다.
export const answerDocument = { baseUrl: 'about:blank', html: `<!doctype html><html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-tutor-shell'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}html,body{margin:0;background:transparent;color:#152642;font:16px/1.55 -apple-system,Roboto,sans-serif}
main{display:flow-root;overflow-wrap:anywhere}main>:first-child{margin-top:0}main>:last-child{margin-bottom:0}
h1,h2,h3,h4,h5,h6{line-height:1.35;margin:.8em 0 .35em}h1{font-size:1.42em}h2{font-size:1.28em}h3{font-size:1.15em}
p,ul,ol,blockquote,pre,.wide{margin:.45em 0}ul,ol{padding-left:1.65em}
blockquote{border-left:3px solid #7294df;padding-left:.7em;color:#455774}
hr{border:0;border-top:1px solid #bcc9dd}code{font-size:.9em;background:#e5ebf3}
pre{background:#e5ebf3;padding:8px;border-radius:6px}pre,.wide,.display,.inline{overflow-x:auto;max-width:100%}
.inline{display:inline-block;vertical-align:middle}.display{display:block;padding:.35em 0}
math[display=block]{width:max-content;min-width:100%;margin:0}
table{border-collapse:collapse;min-width:100%;width:max-content}th,td{border:1px solid #b9c8de;padding:5px 9px;text-align:left}th{background:#e5edfa}
</style></head><body><main id="answer"></main><script nonce="tutor-shell">
const main=document.querySelector('main');
function report(){window.ReactNativeWebView.postMessage(String(Math.max(1,Math.ceil(main.getBoundingClientRect().height))))}
function update(e){if(typeof e.data==='string'){main.innerHTML=e.data;report()}}
document.addEventListener('message',update);window.addEventListener('message',update);
new ResizeObserver(report).observe(main);window.ReactNativeWebView.postMessage('ready');
</script></body></html>` };
