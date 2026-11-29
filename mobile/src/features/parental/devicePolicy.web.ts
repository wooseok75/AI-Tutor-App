import { lockDemoSolution } from '../../services/transport.web';
import { createPolicy, type Action } from './policy';

const key='ai-tutor.parental.v1';
const localPolicy=createPolicy({
  read: async () => localStorage.getItem(key),
  write: async value => localStorage.setItem(key,value),
},()=>crypto.getRandomValues(new Uint8Array(16)));

export const devicePolicy={
  load:localPolicy.load,
  async apply(action:Action,current:string,next:string){
    const view=await localPolicy.apply(action,current,next);
    if(view.locked) await lockDemoSolution();
    return view;
  },
};
