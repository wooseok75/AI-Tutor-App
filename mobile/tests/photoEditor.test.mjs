import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as policy from '../src/features/photoPolicy.ts';

// 네이티브 사진 변환만 대체하고 편집 화면의 실제 버튼·모서리 콜백을 호출한다.
test('두 모서리와 적용·되돌리기·복원·취소·확인을 거쳐 최종 사진만 첨부한다',async()=>{
  const values=[],commits=[],operations=[];
  let cursor=0,cancels=0;
  const hooks={
    useState(initial){
      const i=cursor++;
      if(!(i in values)) values[i]=initial;
      return [values[i],v=>{values[i]=typeof v==='function'?v(values[i]):v;}];
    },
    useRef(initial){return hooks.useState({current:initial})[0];},
  };
  const jsx=(type,props)=>({type,props});
  const native=Object.fromEntries(['Image','Modal','Pressable','ScrollView','Text','View'].map(v=>[v,v]));
  const deps={'react':hooks,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{...native,StyleSheet:{create:x=>x}},
    'react-native-safe-area-context':{SafeAreaView:'safe'},'./ui':{color:{}},'../features/photoPolicy':policy,
    '../features/photos':{preparePhoto:async(p,op)=>{
      operations.push(op);return {uri:p.uri+'-edit',width:op.width??p.height,height:op.height??p.width};
    }}};
  const source=fs.readFileSync(new URL('../src/components/PhotoPreview.tsx',import.meta.url),'utf8');
  const api={};
  new Function('require','exports',ts.transpile(source,{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))(name=>deps[name],api);
  const photo={uri:'original',width:100,height:100};
  function nodes(){
    cursor=0;
    const root=api.PhotoPreview({photo,initialEdit:true,onCancel:()=>cancels++,onEdit:p=>commits.push(p)});
    const flattened=[];
    function visit(node){
      if(!node||typeof node!=='object')return;
      if(Array.isArray(node)){node.forEach(visit);return;}
      flattened.push(node);visit(node.props.children);
    }
    visit(root);return flattened;
  }
  function press(label){nodes().find(n=>n.type==='Pressable' && n.props.children?.props.children===label).props.onPress();}
  function corner(x,y){nodes().find(n=>n.type==='Pressable' && n.props.style?.width).props.onPress({nativeEvent:{locationX:x,locationY:y}});}
  nodes().find(n=>n.props.onLayout).props.onLayout({nativeEvent:{layout:{width:100,height:100}}});
  const load=()=>nodes().find(n=>n.type==='Image' && n.props.onLoad).props.onLoad();
  load();
  press('자르기');corner(10,10);corner(80,90);assert.equal(operations.length,0);
  press('자르기 적용');await Promise.resolve();
  assert.deepEqual(operations[0],{originX:10,originY:10,width:70,height:80});
  load();press('90° 회전');await Promise.resolve();press('실행 취소');
  assert.equal(nodes().find(n=>n.type==='Image').props.source.uri,'original-edit');
  press('원본 복원');assert.equal(nodes().find(n=>n.type==='Image').props.source.uri,'original');
  press('편집 취소');assert.deepEqual(commits,[]);assert.equal(cancels,1);
  nodes().find(n=>n.props.accessibilityLabel==='첨부 사진 확대 및 편집').props.onPress();
  load();press('90° 회전');await Promise.resolve();load();press('확인하고 첨부');
  assert.deepEqual(commits,[{uri:'original-edit',width:100,height:100}]);assert.equal(cancels,1);
});
