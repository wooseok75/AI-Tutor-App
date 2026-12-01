import { View } from 'react-native';
import Svg, { Circle, Line, Rect, Text } from 'react-native-svg';
import { color } from '../components/ui';
import { figureLayout, type Figure } from './figure';

export function ProblemFigure({figure}:{figure:Figure}) {
  const {width,height,scale,origin,project,points}=figureLayout(figure);
  const location=(name:string)=>project(points.get(name)!);
  const gridStep=scale<7?10:scale<18?5:1;
  const ticks=(min:number,max:number)=>{
    const result=[];
    for(let n=Math.ceil(min/gridStep)*gridStep;n<=max;n+=gridStep) if(n!==0) result.push(n);
    return result;
  };
  const xTicks=ticks(-origin.x/scale,(width-origin.x)/scale);
  const yTicks=ticks((origin.y-height)/scale,origin.y/scale);
  return <View accessibilityRole="image" accessibilityLabel="문제 도형" style={{width:'100%',maxWidth:520,aspectRatio:width/height,alignSelf:'center',overflow:'hidden'}}>
    <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
      <Rect width={width} height={height} fill={color.canvas}/>
      {figure.axes && <>
        {xTicks.map(n=>{
          const {x}=project({x:n,y:0});
          return <Line key={n} x1={x} y1={0} x2={x} y2={height} stroke={color.line}/>;
        })}
        {yTicks.map(n=>{
          const {y}=project({x:0,y:n});
          return <Line key={n} x1={0} y1={y} x2={width} y2={y} stroke={color.line}/>;
        })}
        <Line x1={0} y1={origin.y} x2={width} y2={origin.y} stroke={color.muted}/>
        <Line x1={origin.x} y1={0} x2={origin.x} y2={height} stroke={color.muted}/>
        <Text x={width-12} y={origin.y-6} fill={color.muted} fontSize={12}>x</Text>
        <Text x={origin.x+5} y={13} fill={color.muted} fontSize={12}>y</Text>
        <Text x={origin.x-10} y={origin.y+14} fill={color.muted} fontSize={12}>0</Text>
        {xTicks.map(n=><Text key={n} x={origin.x+n*scale} y={origin.y+14} textAnchor="middle" fill={color.muted} fontSize={10}>{n}</Text>)}
        {yTicks.map(n=><Text key={n} x={origin.x-5} y={origin.y-n*scale} textAnchor="end" fill={color.muted} fontSize={10}>{n}</Text>)}
      </>}
      {figure.edges.map(e=>{
        const a=location(e.start),b=location(e.end);
        const dx=b.x-a.x,dy=b.y-a.y;
        const extend=e.kind==='line'?Math.hypot(width,height)/Math.hypot(dx,dy):0;
        return <Line key={e.kind+e.start+e.end} x1={a.x-dx*extend} y1={a.y-dy*extend}
          x2={b.x+dx*extend} y2={b.y+dy*extend} stroke={color.blue} strokeWidth={2}/>;
      })}
      {figure.circles.map(c=>{
        const p=location(c.center);
        return <Circle key={c.center} cx={p.x} cy={p.y} r={c.radius*scale} fill="none" stroke={color.blue} strokeWidth={2}/>;
      })}
      {figure.marks.map(m=>{
        const [a,b,c]=m.points.map(location);
        const x=c?b.x+(a.x+c.x-2*b.x)*0.12:(a.x+b.x)/2;
        const y=c?b.y+(a.y+c.y-2*b.y)*0.12:(a.y+b.y)/2;
        return <Text key={m.points.join('')} x={x} y={y-5} textAnchor="middle" fill={color.ink} fontSize={14}>
          {m.value}{c?'°':''}
        </Text>;
      })}
      {figure.points.map(p=>{
        const {x,y}=project(p);
        return <ReactPoint key={p.name} x={x} y={y} label={p.name}/>;
      })}
    </Svg>
  </View>;
}

function ReactPoint({x,y,label}:{x:number;y:number;label:string}) {
  return <>
    <Circle cx={x} cy={y} r={3.5} fill={color.ink}/>
    <Text x={x+7} y={y-7} fill={color.ink} fontSize={14}>{label}</Text>
  </>;
}
