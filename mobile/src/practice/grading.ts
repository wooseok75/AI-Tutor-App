import type { Figure } from './figure';

export type Problem = {
  id:string; title:string; body:string; kind:'객관식'|'단답형'|'서술형'; difficulty:'기본'|'응용';
  subject:string; unit:string; concept:string; choices:string[]; answer:string; aliases:string[];
  solution:string; explanation:string; rubric:string; weakness:string; purpose:string;
  form:'동치식'|'조건 확인'; unit_suffix:string;
  diagram_required?:boolean; figure?:Figure|null;
};
export type Grade = {status:'정답'|'부분 정답'|'오답'|'판단 보류'; feedback:string; error_type?:string};

// 저장된 정답·모델 피드백은 제출 여부와 현재 PIN 권한을 확인한 뒤 표시한다.
export function visibleResult(p:Problem,result:Grade|null,allowed:boolean){
  if(!result) return null;
  return {status:result.status,feedback:allowed?result.feedback:
    '관련 개념 · '+p.concept+'. 문제의 조건과 내 풀이를 비교해 보세요.',
    solution:allowed?p.solution:''};
}

// 유리수 계수의 x 다항식만 다룬다. 변수 분모·함수·조건식은 별도 판단에 맡긴다.
type Poly = { terms:bigint[]; denominator:bigint };
const constant = (n:bigint, d=1n):Poly => ({terms:[n], denominator:d});
function product(a:Poly,b:Poly):Poly {
  if (a.terms.length+b.terms.length>14) throw Error();
  const terms=Array<bigint>(a.terms.length+b.terms.length-1).fill(0n);
  a.terms.forEach((v,i)=>b.terms.forEach((w,j)=>{terms[i+j]+=v*w;}));
  return {terms,denominator:a.denominator*b.denominator};
}
function polynomial(input:string):Poly {
  if (input.length>100 || /\d\s+\d/.test(input)) throw Error();
  const source=input.trim().replace(/^\$(.+)\$$/,'$1')
    .replace(/\\(?:d?frac)\{(-?\d+)\}\{(\d+)\}/g,'($1/$2)')
    .replace(/\s/g,'').replace(/−/g,'-').replace(/×/g,'*').replace(/÷/g,'/');
  const tokens=source.match(/\d+(?:\.\d+)?|[x()+*/^-]/g)??[];
  if (!tokens.length || tokens.join('')!==source) throw Error();
  let i=0;
  function atom():Poly {
    const t=tokens[i++];
    if (t==='(') { const v=sum(); if(tokens[i++]!==')') throw Error(); return v; }
    if(t==='x') return {terms:[0n,1n],denominator:1n};
    if(!t || !/^\d/.test(t)) throw Error();
    const [whole,frac='']=t.split('.');
    return constant(BigInt(whole+frac),10n**BigInt(frac.length));
  }
  function signed():Poly {
    if(tokens[i]==='-'){i++;return product(constant(-1n),signed());}
    let value=atom();
    if(tokens[i]==='^'){
      const exp=tokens[++i]; i++;
      if(!/^[1-6]$/.test(exp) || value.denominator.toString().length>80 ||
        value.terms.some(v=>v.toString().length>80)) throw Error();
      const base=value; value=constant(1n);
      for(let k=0;k<Number(exp);k++) value=product(value,base);
    }
    return value;
  }
  function term():Poly {
    let value=signed();
    while(i<tokens.length){
      const op=tokens[i];
      if(op==='/' || op==='*') i++;
      else if(op!=='x' && op!=='(') break;
      const right=signed();
      if(op==='/'){
        if(right.terms.length!==1 || right.terms[0]===0n) throw Error();
        value=product(value,constant(right.denominator,right.terms[0]));
      } else value=product(value,right);
    }
    return value;
  }
  function sum():Poly {
    let value=term();
    while(tokens[i]==='+' || tokens[i]==='-'){
      const sign=tokens[i++]==='+'?1n:-1n, b=term(), a=value;
      const terms=Array.from({length:Math.max(a.terms.length,b.terms.length)},(_,j)=>
        (a.terms[j]??0n)*b.denominator+sign*(b.terms[j]??0n)*a.denominator);
      value={terms,denominator:a.denominator*b.denominator};
    }
    return value;
  }
  const value=sum(); if(i!==tokens.length) throw Error(); return value;
}
export function localGrade(p:Problem,response:string):Grade|null {
  const answer=response.trim();
  if(!answer || p.kind==='서술형') return null;
  let correct=(p.kind==='객관식'?[p.answer]:[p.answer,...p.aliases]).some(v=>v.trim()===answer);
  if(!correct && p.kind!=='객관식'){
    if(p.form!=='동치식') return null;
    const unit=p.unit_suffix;
    if(unit && (!answer.endsWith(unit)||!p.answer.endsWith(unit))) return null;
    try {
      const strip=(s:string)=>unit?s.slice(0,-unit.length):s;
      const a=polynomial(strip(answer)), b=polynomial(strip(p.answer));
      correct=Array.from({length:Math.max(a.terms.length,b.terms.length)},(_,i)=>
        (a.terms[i]??0n)*b.denominator===(b.terms[i]??0n)*a.denominator).every(Boolean);
    } catch {return null;}
  }
  return correct ? {status:'정답',feedback:p.concept+'을 적용한 답이 맞아요.'} :
    {status:'오답',feedback:'제출한 값이 조건에 맞지 않아요. '+p.concept+'을 이용해 다시 확인해 보세요.'};
}
