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
    if(message.method==='Fetch.requestPaused'){
      const {requestId,request}=message.params;
      const path=new URL(request.url).pathname;
      const code=request.postData;
      const valid=path!=='/demo/session' || code==='fixture-code';
      const payload=path==='/demo/status' ? {live:true}
        : path==='/demo/session' ? {token:'fixture-token',remaining:6,expires:Math.floor(Date.now()/1000)+300}
        : path==='/demo/usage' ? {remaining:6} : {ended:true};
      void command('Fetch.fulfillRequest',{requestId,responseCode:valid?200:401,
        responseHeaders:[{name:'Content-Type',value:'application/json'},
          {name:'Access-Control-Allow-Origin',value:origin},{name:'Access-Control-Allow-Headers',value:'authorization,x-demo-request'},
          {name:'Access-Control-Allow-Methods',value:'GET,POST,OPTIONS'},{name:'Cross-Origin-Resource-Policy',value:'cross-origin'}],
        body:Buffer.from(JSON.stringify(valid?payload:{detail:'invalid'})).toString('base64')});
    }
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
  if(process.env.TUTOR_EXPECT_CONNECTED==='1')
    await command('Fetch.enable',{patterns:[{urlPattern:'https://*/demo/*'}]});
  if (process.env.TUTOR_MOBILE_VIEW==='1') {
    await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await command('Emulation.setTouchEmulationEnabled',{enabled:true});
  } else await command('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await command('Page.navigate',{url:origin});
  await text(/힌트 모드/);
  assert.equal(await evaluate('crossOriginIsolated'),true);
  const sidebar=await evaluate(`(()=>{const tabs=document.querySelectorAll('[role="tab"]');return tabs[0].getBoundingClientRect().left===tabs[1].getBoundingClientRect().left})()`);
  assert.equal(sidebar,process.env.TUTOR_MOBILE_VIEW!=='1');
  const click=(label)=>evaluate('Array.from(document.querySelectorAll("[role=button],[role=tab],button")).find(el => el.textContent.includes('+JSON.stringify(label)+'))?.click()');
  assert.equal(await evaluate("document.body.innerText.includes('음성으로 질문하기')"),false);
  await evaluate(`document.querySelector('[aria-label="힌트 모드로 시작"]').click()`);
  await text(/수식 예시 입력/);
  const pressLabel=label=>evaluate(`document.querySelector(${JSON.stringify('[aria-label='+JSON.stringify(label)+']')})?.click()`);
  const selectTab=label=>evaluate(`Array.from(document.querySelectorAll('[role="tab"]')).find(el=>el.textContent.trim()===${JSON.stringify(label)})?.click()`);
  await pressLabel('답변 모드 선택');
  await pressLabel('풀이 모드 선택');
  await text(/풀이가 궁금한 문제/);
  await pressLabel('답변 모드 선택');
  await pressLabel('힌트 모드 선택');
  const input = '[aria-label="질문 입력"]';
  const focus = () => evaluate('document.querySelector('+JSON.stringify(input)+').focus()');
  const enter = async (modifiers=0) => {
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r',modifiers});
    await command('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers});
  };
  await focus();
  await enter();
  // RN Web에서 Enter 뒤 예정된 포커스 해제가 다음 입력으로 넘어가지 않게 기다린다.
  await wait(80);
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="질문 1 복습 예정"]')`),false);
  await click('수식 예시 입력');
  assert.equal(await evaluate('document.querySelector('+JSON.stringify(input)+').value'),'수식 예시');
  await focus();
  await enter(8);
  assert.equal(await evaluate('document.querySelector('+JSON.stringify(input)+').value.endsWith("\\n")'),true);
  for (const event of [{isComposing:true},{keyCode:229}]) {
    assert.equal(await evaluate('document.querySelector('+JSON.stringify(input)+').dispatchEvent(new KeyboardEvent("keydown",'+
      JSON.stringify({key:'Enter',bubbles:true,cancelable:true,...event})+'))'),true);
  }
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="질문 1 복습 예정"]')`),false);
  assert.equal(await evaluate('document.activeElement?.getAttribute("aria-label")'),'질문 입력');
  assert.equal(await evaluate('document.querySelector(\'[aria-label="질문 전송"]\').getAttribute("aria-disabled")'),null);
  await enter();
  await enter();
  await text(/복습 예정/);
  for(let i=0;i<120&&!await evaluate('!!document.querySelector("iframe")?.contentDocument?.querySelector("math")');i++) await wait(100);
  assert.equal(await evaluate('!!document.querySelector("iframe")?.contentDocument?.querySelector("math")'),true);
  await text(/답변 다시 생성/);
  assert.equal(await evaluate("document.querySelectorAll('iframe').length"),1);
  assert.equal(await evaluate("(()=>{const frame=document.querySelector('iframe');return frame.clientHeight >= frame.contentDocument.querySelector('main').scrollHeight})()"),true);
  await command('Page.reload');
  await text(/수식 예시/);
  await evaluate(`document.querySelector('[aria-label="힌트 모드로 시작"]').click()`);
  await text(/파일을 끌어 놓거나/);
  await wait(150);
  const makeFile = `(width,color)=>{
    const canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=20;
    const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,width,20);
    const bytes=Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]),c=>c.charCodeAt(0));
    const data=new DataTransfer();
    data.items.add(new File([bytes],'problem.png',{type:'image/png'}));
    return data;
  }`;
  async function imageWidth(width) {
    for(let i=0;i<40;i++){
      if(await evaluate(`document.querySelector('[aria-label="첨부 이미지 미리보기"] img')?.naturalWidth===${width}`)) return;
      await wait(100);
    }
    assert.fail(JSON.stringify({width,errors,body:await evaluate('document.body.innerText'),
      images:await evaluate('Array.from(document.images).map(i=>[i.naturalWidth,i.width])')}));
  }
  await evaluate(`window.dispatchEvent(new DragEvent('drop',{cancelable:true,dataTransfer:(${makeFile})(31,'red')}))`);
  await imageWidth(31);
  await evaluate(`window.dispatchEvent(new ClipboardEvent('paste',{cancelable:true,clipboardData:(${makeFile})(47,'blue')}))`);
  await imageWidth(47);
  await evaluate(`document.querySelector('[aria-label="첨부 이미지 미리보기"]').click()`);
  await text(/닫기/);
  assert.equal(await evaluate("document.body.innerText.includes('90° 회전') || document.body.innerText.includes('자르기 적용')"),false);
  await click('닫기');
  await evaluate(`document.querySelector('[aria-label="첨부 삭제"]').click()`);
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="첨부 이미지 미리보기"]')`),false);
  await evaluate(`(()=>{
    const native=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){
      if(this.type!=='file')return native.call(this);
      if(this.hasAttribute('capture'))throw Error('카메라 속성이 설정됐어요.');
      this.files=(${makeFile})(62,'green').files;
      this.dispatchEvent(new Event('change'));
    };
    document.querySelector('[aria-label="문제 사진 첨부"]').click();
    HTMLInputElement.prototype.click=native;
  })()`);
  await imageWidth(62);
  await focus();
  await enter();
  await text(/복습 예정/);
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="음성 질문 녹음"]')`),false);
  await text(/답변 다시 생성/);
  await pressLabel('질문 1 학습 완료');
  await text(/학습 완료 · 기록 열기/);
  await command('Page.reload');
  await text(/사진 문제/);
  await click('사진 문제');
  await text(/학습 완료 · 기록 열기/);
  await imageWidth(62);
  await focus();
  await command('Input.insertText',{text:'1/2+1/3을 어떻게 풀까요?'});
  await enter();
  await text(/답변 다시 생성/);
  const hasHint=()=>evaluate(`Array.from(document.querySelectorAll("iframe")).some(f=>f.contentDocument?.body.innerText.includes('가장 작은 공배수'))`);
  for(let i=0;i<40&&!await hasHint();i++) await wait(100);
  assert.ok(await hasHint());
  await focus();
  await command('Input.insertText',{text:'1/2+1/3=2/5'});
  await enter();
  await text(/1\/2\+1\/3=2\/5/);
  await text(/답변 다시 생성/);
  await pressLabel('질문 2 복습 예정');
  await selectTab('학습 기록');
  await text(/복습 예정 · 1/);
  assert.ok(await evaluate(`!!document.querySelector('[aria-label="사진 문제 학습 기록 열기"]')`));
  assert.ok(await evaluate(`!!document.querySelector('[aria-label="분수의 덧셈과 통분 학습 기록 열기"]')`));
  await selectTab('홈');
  await click('연습 문제 열기');
  await text(/복습 예정에서 문제를 골라/);
  await pressLabel('분수의 덧셈과 통분 학습 기록 열기');
  await text(/취약점 및 막힌 원인/);
  await text(/관련 핵심 개념/);
  const reason=()=>evaluate(`Array.from(document.querySelectorAll("iframe")).some(f=>f.contentDocument?.body.innerText.includes('분모가 다른 상태'))`);
  for(let i=0;i<40&&!await reason();i++) await wait(100);
  assert.ok(await reason());
  await click('유사 문제 2개 풀기');
  await text(/문제 1 \/ 2 · 기본.*모의 연습/);
  await evaluate(`document.querySelector('[aria-label="연습 답안"]').focus()`);
  await command('Input.insertText',{text:'3/4'});
  await click('답안 제출');
  await text(/정답/);
  await click('다음 문제');
  await text(/문제 2 \/ 2 · 기본.*모의 연습/);
  await pressLabel('12');
  await click('답안 제출');
  await text(/정답/);
  await click('‹ 학습 기록');
  await click('제목 수정');
  await evaluate(`(()=>{const input=document.querySelector('[aria-label="문제 제목"]');input.focus();input.select()})()`);
  await command('Input.insertText',{text:'내 분수 복습'});
  await click('제목 저장');
  await text(/내 분수 복습/);
  await click('학습 완료');
  await command('Page.reload');
  await text(/힌트 모드/);
  await selectTab('학습 기록');
  await text(/학습 완료 · 2/);
  await text(/내 분수 복습/);
  await evaluate('window.confirm=()=>true');
  await pressLabel('내 분수 복습 학습 기록 삭제');
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="내 분수 복습 학습 기록 열기"]')`),false);
  await selectTab('홈');
  await pressLabel('힌트 모드로 시작');
  await focus();
  await command('Input.insertText',{text:'좌표평면 위 삼각형을 이등분하는 직선은 어떻게 구할까요?'});
  await enter();
  await text(/답변 다시 생성/);
  await pressLabel('질문 1 복습 예정');
  await pressLabel('질문 1 학습 기록 열기');
  await click('유사 문제 2개 풀기');
  const diagram=`[aria-label="문제 도형"] svg`;
  await text(/문제 1 \/ 2 · 기본/);
  assert.equal(await evaluate(`document.querySelector('${diagram}')?.getAttribute('viewBox')`),'0 0 420 280');
  await click('다음 문제');
  await text(/문제 2 \/ 2 · 기본/);
  assert.equal(await evaluate(`document.querySelector('${diagram}')?.textContent.includes('C')`),true);
  await command('Page.reload');
  await text(/힌트 모드/);
  await selectTab('학습 기록');
  await pressLabel('좌표평면 위 삼각형을 이등분하는 직선은 어떻게 구할까요? 학습 기록 열기');
  await click('유사 문제 2개 풀기');
  await text(/문제 2 \/ 2 · 기본/);
  assert.equal(await evaluate(`document.querySelector('${diagram}')?.textContent.includes('C')`),true);
  await selectTab('홈');
  await pressLabel('힌트 모드로 시작');
  await focus();
  await command('Input.insertText',{text:'통분이 뭐야?'});
  await enter();
  await text(/답변 다시 생성/);
  await pressLabel('질문 1 복습 예정');
  await pressLabel('질문 1 학습 기록 열기');
  await click('핵심 개념 설명 요청');
  const conceptSaved=()=>evaluate(`Array.from(document.querySelectorAll("iframe")).some(f=>f.contentDocument?.body.innerText.includes('분수의 크기를 유지하면서'))`);
  for(let i=0;i<40&&!await conceptSaved();i++) await wait(100);
  assert.ok(await conceptSaved());
  await text(/오답 원인을 판단할 풀이 근거가 부족/);
  await click('마이페이지');
  if(process.env.TUTOR_EXPECT_CONNECTED==='1'){
    await text(/체험 코드를 입력하면/);
    async function submitCode(code) {
      await evaluate('document.querySelector(\'[aria-label="체험 접속 코드"]\').focus()');
      await command('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
      await command('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
      await command('Input.insertText',{text:code});
      await enter();
    }
    await submitCode('invalid-code');
    await text(/올바르지 않거나 만료/);
    await submitCode('fixture-code');
    await text(/실제 AI 이용 가능/);
    assert.equal(await evaluate("document.body.innerText.includes('남은 사용량 확인')"),false);
    await click('상세 안내');
    await text(/남은 호출 단위 6/);
    await click('AI 과외 시작하기');
    await text(/서버 연결 모드/);
    await command('Page.reload');
    await text(/힌트 모드/);
    await evaluate(`document.querySelector('[aria-label="힌트 모드로 시작"]').click()`);
    await text(/서버 연결 모드/);
    await click('마이페이지');
    await evaluate("Object.keys(localStorage).filter(key=>key.startsWith('tutor.demo.session.v1:')).forEach(key=>localStorage.setItem(key,JSON.stringify({token:'fixture-token',expires:1})))");
    await command('Page.reload');
    await text(/체험 시간이 끝났어요/);
    await click('마이페이지');
    await click('체험 종료');
    await text(/체험 코드를 입력하면/);
  }else{
    await text(/이 발표 사이트는 무료 모의 체험/);
    assert.equal(await evaluate("document.body.innerText.includes('실제 AI 체험 시작')"),false);
  }
  await click('학부모 설정');
  await click('PIN 등록');
  for(const label of ['새 PIN','새 PIN 확인']){
    const result=await evaluate('(()=>{const el=Array.from(document.querySelectorAll("input")).find(input=>input.getAttribute("aria-label")==='+JSON.stringify(label)+');el?.focus();return !!el;})()');
    assert.equal(result,true);
    await command('Input.insertText',{text:'482639'});
  }
  await click('PIN 등록');
  await text(/설정을 저장했어요/);
  await click('풀이 모드 잠금');
  await evaluate(`document.querySelector('[aria-label="현재 PIN"]').focus()`);
  await command('Input.insertText',{text:'482639'});
  await click('풀이 모드 잠금');
  await text(/풀이 모드가 잠겨 있어요/);
  await command('Page.reload');
  await text(/힌트 모드/);
  assert.equal(await evaluate(`document.querySelector('[aria-label="풀이 모드로 시작"]').getAttribute('aria-disabled')`),'true');
  await click('마이페이지');
  await click('학부모 설정');
  await text(/PIN 변경/);
  assert.equal(await evaluate("localStorage.getItem('ai-tutor.parental.v1').includes('482639')"),false);
  console.log('사진·학습 상태·PIN 복원과 체험 설정 확인');
  console.log('수식·기록 복원, 파일 선택·드롭·붙여넣기·미리보기·교체·삭제·모의 이미지 전송 확인');
}finally{
  socket?.close();
  browser.kill();
  await wait(500);
  try{await rm(profile,{recursive:true,force:true,maxRetries:2});}catch{}
}
