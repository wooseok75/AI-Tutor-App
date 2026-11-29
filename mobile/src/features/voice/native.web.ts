import type { Capture } from './session';

export function sweepRecordings() {}

export function createCapture(signal:AbortSignal):Capture {
  let stream:MediaStream|undefined, recorder:MediaRecorder|undefined, uri:string|undefined;
  let chunks:Blob[]=[];
  return {
    async start(){
      if(!navigator.mediaDevices || typeof MediaRecorder==='undefined') throw Error('HTTPS에서 마이크를 사용할 수 있는 브라우저로 열어 주세요.');
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(signal.aborted){stream.getTracks().forEach(track=>track.stop());return;}
      const mimeType=['audio/mp4','audio/webm;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
      if(!mimeType) throw Error('이 브라우저에서 지원하는 녹음 형식이 없어요.');
      recorder=new MediaRecorder(stream,{mimeType,audioBitsPerSecond:64000});
      recorder.ondataavailable=event=>{if(event.data.size) chunks.push(event.data);};
      recorder.start();
    },
    async finish(){
      const current=recorder;
      if(!current || current.state==='inactive') throw Error('녹음이 이미 종료됐어요.');
      await new Promise<void>((resolve,reject)=>{
        current.onstop=()=>resolve();
        current.onerror=()=>reject(Error('녹음을 마치지 못했어요.'));
        current.stop();
      });
      stream?.getTracks().forEach(track=>track.stop());
      const blob=new Blob(chunks,{type:current.mimeType});
      if(!blob.size || blob.size>2*1024*1024) throw Error('녹음은 최대 2 MiB예요.');
      return uri=URL.createObjectURL(blob);
    },
    async dispose(){
      if(recorder && recorder.state!=='inactive') recorder.stop();
      stream?.getTracks().forEach(track=>track.stop());
      if(uri) URL.revokeObjectURL(uri);
      chunks=[];
    }
  };
}
