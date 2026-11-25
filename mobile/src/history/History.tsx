import { useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { color } from '../components/ui';
import type { ChatState } from '../features/useChat';
import type { Summary } from './store';

function Action({label,press}:{label:string;press():void}) {
  return <Pressable accessibilityRole="button" style={s.action} onPress={press}><Text style={s.link}>{label}</Text></Pressable>;
}
function Row({item,open}:{item:Summary;open():void}) {
  return <Pressable accessibilityRole="button" onPress={open} style={s.row}>
    {!!item.thumbnail && <Image source={{uri:item.thumbnail}} style={s.thumb}/>}
    <View style={{flex:1,gap:4}}><Text style={s.title}>{item.title}</Text>
      <Text style={s.info}>{[item.subject,item.unit,item.solved?'해결 완료':'학습 중'].filter(Boolean).join(' · ')}</Text>
      <Text style={s.info}>{new Date(item.updated).toLocaleString('ko-KR')} · 이어서 학습</Text></View>
  </Pressable>;
}
export function Recent({chat,open,all}:{chat:ChatState;open(id:string):void;all():void}) {
  return <View><View style={s.bar}><Text style={s.heading}>최근 학습</Text><Action label="전체 기록" press={all}/></View>
    {!chat.items.length && <Text style={s.info}>첫 질문을 보내면 여기에 저장돼요.</Text>}
    {chat.items.slice(0,3).map(item=><Row key={item.id} item={item} open={()=>open(item.id)}/>)}</View>;
}
export function History({chat,open,close,openNote}:{chat:ChatState;open(id:string):void;close():void;openNote(id:string):void}) {
  const [query,setQuery]=useState(''), [subject,setSubject]=useState(''), [editing,edit]=useState(''), [name,setName]=useState('');
  const items=chat.items.filter(i=>(!subject||i.subject===subject) && (i.title+' '+i.concepts).toLowerCase().includes(query.trim().toLowerCase()));
  function confirmDelete(id?:string) {
    const linked=id ? chat.items.some(i=>i.id===id && i.noteId) : chat.notes.length>0;
    Alert.alert(id?'이 학습 기록을 삭제할까요?':'전체 학습 기록을 삭제할까요?', (linked?'연결된 오답노트와 메모도 함께 삭제돼요. ':'')+'대화·분석과 더 이상 사용하지 않는 문제 사진이 삭제돼요. 복구할 수 없어요.', [
      {text:'취소',style:'cancel'},{text:id?'삭제':'전체 삭제',style:'destructive',onPress:()=>chat.remove(id)}]);
  }
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
    <View style={s.bar}><Text accessibilityRole="header" style={s.heading}>학습 기록</Text><Action label="닫기" press={close}/></View>
    <TextInput accessibilityLabel="제목 및 개념 검색" placeholder="제목 또는 개념 검색" value={query} onChangeText={setQuery} style={s.input}/>
    <View style={s.actions}>{['',...new Set(chat.items.map(i=>i.subject).filter(Boolean))].map(v=>
      <Action key={v} label={(subject===v?'✓ ':'')+(v||'전체 과목')} press={()=>setSubject(v)}/>)}</View>
    {items.map(item=><View key={item.id}><Row item={item} open={()=>open(item.id)}/>
      {editing===item.id && <TextInput accessibilityLabel="새 학습 제목" maxLength={80} style={s.input} value={name} onChangeText={setName}/>}
      <View style={s.actions}>
        <Action label={editing===item.id?'제목 저장':'제목 수정'} press={()=>{if(editing===item.id){if(name.trim()){chat.rename(item.id,name);edit('');}}else{edit(item.id);setName(item.title);}}}/>
        <Action label={item.solved?'학습 중으로':'해결 완료로'} press={()=>chat.markSolved(item.id,!item.solved)}/>
        <Action label="삭제" press={()=>confirmDelete(item.id)}/>
        <Action label={item.noteId?'오답노트에 저장됨 · 열기':'오답노트에 저장'} press={()=>item.noteId?openNote(item.noteId):chat.saveNote(item.id)}/>
      </View></View>)}
    {!items.length && <Text style={s.info}>표시할 학습 기록이 없어요.</Text>}
    {!!chat.items.length && <Action label="전체 학습 기록 삭제" press={()=>confirmDelete()}/>}
  </ScrollView>;
}
const s=StyleSheet.create({
  page:{padding:20,gap:12},bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  heading:{fontSize:20,fontWeight:'700',color:color.ink},title:{fontSize:16,fontWeight:'600',color:color.ink},
  row:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:12,borderBottomWidth:1,borderColor:color.line},
  thumb:{width:52,height:52,borderRadius:8},info:{fontSize:13,color:color.muted},link:{color:color.blue,fontWeight:'600'},
  actions:{flexDirection:'row',flexWrap:'wrap'},action:{padding:10},input:{padding:12,borderRadius:12,backgroundColor:color.pale,color:color.ink},
});
