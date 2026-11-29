import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const executable=process.argv[2];
const origin=process.argv[3]??'http://127.0.0.1:8090';
const profile=await mkdtemp(join(tmpdir(),'tutor-browser-'));
const browser=spawn(executable,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-features=msEdgeFirstRunExperience','--remote-debugging-port=0',
  '--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
browser.on('error',()=>{});
let socket;
try {
  let port;
  for(let i=0;i<80&&!port;i++){
    await wait(100);
    try{port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0].trim();}
    catch{}
  }
  assert.ok(port,'Chrome/Edge debugging port');
  const page=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;
  const pending=new Map(), errors=[];
  socket.onmessage=({data})=>{
    const message=JSON.parse(data);
    if(message.method==='Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description);
    if(message.method==='Log.entryAdded' && message.params.entry.level==='error') errors.push(message.params.entry.text);
    if(message.id){pending.get(message.id)?.(message);pending.delete(message.id);}
  };
  function command(method,params={}){
    return new Promise(resolve=>{
      const request=++id;
      pending.set(request,resolve);
      socket.send(JSON.stringify({id:request,method,params}));
    });
  }
  async function evaluate(expression){
    const message=await command('Runtime.evaluate',{expression,returnByValue:true});
    return message.result?.result?.value;
  }
  async function text(pattern){
    for(let i=0;i<80;i++){
      const content=await evaluate('document.body?.innerText');
      if(pattern.test(content??''))return;
      await wait(150);
    }
    assert.fail(JSON.stringify({pattern:String(pattern),body:await evaluate('document.body?.innerText'),errors}));
  }
  await command('Runtime.enable');await command('Log.enable');
  await command('Page.navigate',{url:origin});
  await text(/텍스트로 질문/);
  assert.equal(await evaluate('crossOriginIsolated'),true);
  const click=(label)=>evaluate('Array.from(document.querySelectorAll("[role=button],button")).find(el => el.textContent.includes('+JSON.stringify(label)+'))?.click()');
  await click('텍스트로 질문');
  await text(/수식 예시 입력/);
  await click('수식 예시 입력');
  await evaluate('document.querySelector("[aria-label=\\\"질문 전송\\\"]").click()');
  await text(/오답노트에 저장/);
  for(let i=0;i<120&&!await evaluate('!!document.querySelector("iframe")?.contentDocument?.querySelector("math")');i++) await wait(100);
  assert.equal(await evaluate('!!document.querySelector("iframe")?.contentDocument?.querySelector("math")'),true);
  await command('Page.reload');
  await text(/수식 예시/);
  console.log('홈, 모의 수식 질문, MathML, 새로고침 후 학습 기록 확인');
}finally{
  socket?.close();
  browser.kill();
  await wait(500);
  try{await rm(profile,{recursive:true,force:true,maxRetries:2});}catch{}
}
