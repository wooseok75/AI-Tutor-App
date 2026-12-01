export type Point = {name:string;x:number;y:number};
export type Figure = {
  axes:boolean;
  points:Point[];
  edges:{start:string;end:string;kind:'line'|'segment'}[];
  circles:{center:string;radius:number}[];
  marks:{points:string[];value:number}[];
  task:'none'|'slope'|'y_intercept'|'triangle_area';
  task_points:string[];
};

// 저장된 예전 문제도 다시 열 수 있도록 도형 메타데이터의 빈 값은 허용한다.
export function figureReference(body:string) {
  return /(?:아래|위|다음|오른쪽|왼쪽|옆|주어진|첨부된?)(?:의)?(?:그림|도형|그래프|좌표평면)|(?:그림|도형|그래프)(?:과|와|에서|을참고|를참고|에표시)|그림[0-9]/.test(body.normalize('NFKC').replace(/\s+/g,''));
}

export function readFigure(value:unknown,body:string):Figure|null {
  if (!value || typeof value!=='object') return null;
  const f=value as Figure;
  const validInt=(n:number,bound:number)=>Number.isSafeInteger(n)&&Math.abs(n)<=bound;
  if (typeof f.axes!=='boolean' || !Array.isArray(f.points) || f.points.length<1 || f.points.length>8 ||
      !Array.isArray(f.edges) || f.edges.length>12 || !Array.isArray(f.circles) || f.circles.length>2 ||
      !Array.isArray(f.marks) || f.marks.length>4 || !Array.isArray(f.task_points) ||
      !['none','slope','y_intercept','triangle_area'].includes(f.task)) return null;
  if (!f.points.every(p=>p && typeof p.name==='string' && /^[A-Z]$/.test(p.name) && validInt(p.x,50) && validInt(p.y,50))) return null;
  const names=new Set(f.points.map(p=>p.name));
  const positions=new Set(f.points.map(p=>[p.x,p.y].join(',')));
  const text=body.normalize('NFKC').replace(/−/g,'-').replace(/\s+|\\(?:left|right|,|;|!)|[$\x60{}*]/g,'');
  const given=[...text.matchAll(/([A-Z])\((-?\d{1,2}),(-?\d{1,2})\)/g)];
  if (names.size!==f.points.length || positions.size!==f.points.length ||
      !f.points.every(p=>given.some(([,name,x,y])=>name===p.name && Number(x)===p.x && Number(y)===p.y)) ||
      !given.every(([,name,x,y])=>f.points.some(p=>name===p.name && Number(x)===p.x && Number(y)===p.y))) return null;
  const taskSize=f.task==='none'?0:f.task==='triangle_area'?3:2;
  if (!f.edges.every(e=>e && names.has(e.start) && names.has(e.end) && e.start!==e.end && ['segment','line'].includes(e.kind)) ||
      !f.circles.every(c=>c && names.has(c.center) && validInt(c.radius,30) && c.radius>0) ||
      !f.marks.every(m=>m && Array.isArray(m.points) && [2,3].includes(m.points.length) &&
        new Set(m.points).size===m.points.length && m.points.every(p=>names.has(p)) && validInt(m.value,179) && m.value>0) ||
      f.task_points.length!==taskSize || new Set(f.task_points).size!==taskSize || !f.task_points.every(p=>names.has(p))) return null;
  return f;
}

// x와 y에 같은 배율을 써서 작은 화면에서도 기울기와 각도를 보존한다.
export function figureLayout(f:Figure) {
  const width=420,height=280,padding=35;
  const points=new Map(f.points.map(p=>[p.name,p]));
  const bounds=[...f.points,...f.circles.flatMap(c=>{
    const p=points.get(c.center)!;
    return [{x:p.x-c.radius,y:p.y-c.radius},{x:p.x+c.radius,y:p.y+c.radius}];
  }),...(f.axes?[{x:0,y:0}]:[])];
  const xs=bounds.map(p=>p.x),ys=bounds.map(p=>p.y);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const scale=Math.min((width-padding*2)/Math.max(2,maxX-minX),(height-padding*2)/Math.max(2,maxY-minY));
  const origin={x:width/2-(minX+maxX)*scale/2,y:height/2+(minY+maxY)*scale/2};
  const project=(p:{x:number;y:number})=>({x:origin.x+p.x*scale,y:origin.y-p.y*scale});
  return {width,height,scale,origin,project,points};
}
