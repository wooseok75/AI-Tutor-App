import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const color = { ink: '#152642', muted: '#4D6079', blue: '#2459CF', pale: '#EDF3FF', line: '#D5DEEB', paper: '#FFFFFF', canvas: '#F7F9FD' };
const paths = {
  home: 'M3 10 12 3l9 7v10h-6v-7H9v7H3z',
  chat: 'M4 4h16v13H9l-5 4z M8 9h8 M8 13h5',
  book: 'M5 3h14v18l-7-4-7 4z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21a8 8 0 0 1 16 0',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  pen: 'm4 16 12-12 4 4L8 20l-5 1z M14 6l4 4',
  image: 'M3 4h18v16H3z M4 18l6-6 4 4 3-3 4 4 M8 8h.1',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  send: 'M12 19V5 M5 12l7-7 7 7',
  plus: 'M12 5v14 M5 12h14',
  mic: 'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 11v1a7 7 0 0 0 14 0v-1 M12 19v3 M9 22h6',
  stop: 'M6 6h12v12H6z',
  spark: 'm12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8z',
  close: 'm6 6 12 12 M18 6 6 18',
  chevronDown: 'm6 9 6 6 6-6',
  chevronUp: 'm6 15 6-6 6 6',
  trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
} as const;
export type Glyph = keyof typeof paths;
export function Icon({ name, tint = color.blue, size = 22 }: { name: Glyph; tint?: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}><Path d={paths[name]} stroke={tint} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
export function IconButton({ name, label, onPress, primary, disabled }: { name: Glyph; label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.iconButton, primary && { backgroundColor: color.blue }, (pressed || disabled) && { opacity: 0.5 }]}>
    <Icon name={name} tint={primary ? '#fff' : color.blue} />
  </Pressable>;
}
export const tabs = { home: '홈', chat: 'AI 튜터', book: '학습 기록', user: '마이페이지' } as const;
export type Tab = keyof typeof tabs;
export function TabBar({ tab, select, sidebar=false }: { tab: Tab; select: (t: Tab) => void; sidebar?:boolean }) {
  return <View style={sidebar ? s.sidebar : s.bar}>{(Object.keys(tabs) as Tab[]).map(key => {
    const tint = key === tab ? color.blue : color.muted;
    return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: key === tab }} onPress={() => select(key)}
      style={sidebar?[s.sideTab,key===tab&&{backgroundColor:color.pale}]:s.tab}>
      <View style={[s.tabIcon, key === tab && { backgroundColor: color.pale }]}><Icon name={key} tint={tint} size={20} /></View>
      <Text style={{ color: tint, fontSize: 12, fontWeight: key === tab ? '700' : '500' }}>{tabs[key]}</Text>
    </Pressable>;
  })}</View>;
}
const s = StyleSheet.create({
  iconButton: { minWidth: 44, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: color.pale },
  bar: { flexDirection: 'row', borderTopWidth: 1, borderColor: color.line, paddingVertical: 6, backgroundColor:color.paper },
  sidebar: { width: 184, padding: 14, gap: 8, borderRightWidth: 1, borderColor: color.line, backgroundColor:color.paper },
  sideTab: { minHeight:48, flexDirection:'row', alignItems:'center', borderRadius:12 },
  tab: { flex: 1, minHeight:54, alignItems: 'center', justifyContent:'center', gap: 4, paddingVertical: 4 },
  tabIcon: { paddingHorizontal: 14, paddingVertical: 3, borderRadius: 20 },
});
