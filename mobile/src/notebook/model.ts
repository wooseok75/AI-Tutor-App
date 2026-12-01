import type { Message } from '../features/mockTutor';
import type { LearningAnalysis } from '../features/learning';
import type { Summary } from '../history/store';

export const states = ['복습 전', '복습 중', '복습 완료'] as const;
export type ReviewState = typeof states[number];
export const studyGroups = [['복습 전','복습 예정'],['복습 중','학습 중'],['복습 완료','학습 완료']] as const;
export const studyLabel = (state:ReviewState) => studyGroups.find(([key])=>key===state)?.[1] ?? '학습 중';
export type Note = {
  id: string; session: string; question: number | null; title: string; saved: number; reviewed: number | null;
  state: ReviewState; memo: string; favorite: number; basis: number | null; revision: string | null;
  detail: string | null; generated: number | null; refreshed: number | null;
  archived?: number;
};
export const sections = ['문제의 핵심', '개념과 공식', '첫 어려움', '풀이 과정', '복습할 내용'] as const;
export type Section = typeof sections[number];
export type Passage = { section: Section; id: number; start: number; end: number };
export type Source = { id: number; role: 'user' | 'tutor'; text: string };
export type Packet = { sources: Source[]; evidence: number[]; concepts: string[];
  observations: { ids:number[]; error_type:string; confidence:string }[] };

// 선택한 질문과 원본 ID가 확인된 풀이 시도만 사용한다.
export function noteContext(note: Pick<Note, 'question'>, messages: Message[], analyses: Record<number, LearningAnalysis>) {
  const id = note.question ?? messages.find(m => m.role === 'user')?.id;
  const question = messages.find(m => m.id === id && m.role === 'user');
  const scoped: Record<number, LearningAnalysis> = {};
  if (!question) return {messages:[], analyses:scoped};
  const ids=new Set([question.id]);
  for(const {answer,data,evidence} of verified(messages,analyses)) {
    if(data.problem_message_id===question.id && answer>question.id+1 &&
        evidence.some(e=>e.message_id===answer-1) && messages.some(m=>m.id===answer && m.role==='tutor' && m.status==='complete')) {
      ids.add(answer-1);
    }
  }
  const selected=messages.filter(m=>m.role==='user'?ids.has(m.id):ids.has(m.id-1));
  for(const m of selected) if(m.role==='tutor' && analyses[m.id]) scoped[m.id]=analyses[m.id];
  return { messages: selected, analyses: scoped };
}

export function noteSummary(note: Pick<Note,'question'>, session: Summary, messages: Message[], analyses: Record<number, LearningAnalysis>): Summary {
  const scoped = noteContext(note, messages, analyses);
  const first = scoped.messages[0], values = Object.values(scoped.analyses);
  return { ...session, title: values.find(a=>a.study_title)?.study_title || first?.text.trim().slice(0,80) || (first?.photo || first?.missingPhoto ? '사진 문제' : '저장된 문제'),
    thumbnail: first?.photo?.uri ?? null, subject: values.at(-1)?.subject ?? '', unit: values.at(-1)?.unit ?? '',
    concepts: values.flatMap(a => [...a.core, ...a.understood, ...a.suspected, ...a.review]).join(' ') };
}

export function questionTitle(note:Pick<Note,'title'>|undefined, sessionTitle:string, question:Message,
  first:boolean, inferred:string) {
  const initial=question.text.slice(0,48)||'사진 문제';
  return note?.title || (first && sessionTitle!==initial ? sessionTitle : inferred);
}

export function revision(messages: Message[]) {
  return ['q', messages.at(-1)?.id ?? 0, messages.filter(m => m.role === 'tutor' && m.status === 'complete').length].join('/');
}
// 분석이 인용한 문구가 실제 학생 발화에 남아 있는 경우만 근거로 표시한다.
export function verified(messages: Message[], analyses: Record<number, LearningAnalysis>) {
  return Object.entries(analyses).map(([answer, data]) => ({
    answer: Number(answer), data,
    evidence: data.evidence.filter(e => e.quote.trim() && messages.some(m =>
      m.role === 'user' && m.id === e.message_id && m.text.includes(e.quote))),
  })).filter(a => a.data.confidence !== '근거 부족' && a.evidence.length && a.evidence.length === a.data.evidence.length);
}
type Observation = ReturnType<typeof verified>[number];
type ConceptCard = {
  name: string;
  errors: Set<LearningAnalysis['error_type']>;
  review: Set<string>;
  evidence: Map<number, string>;
  history: Observation[];
  latest: Observation;
  lastDifficulty: Observation;
  understood: boolean;
};

function conceptName(name: string) {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ');
}

// 세션 내 응답 ID 순으로 읽고, 그 개념을 직접 언급한 유효 관찰만 상태에 반영한다.
export function conceptCards(observations: Observation[]) {
  const cards = new Map<string, ConceptCard>();
  for (const observation of [...observations].sort((a, b) => a.answer - b.answer)) {
    const { data, evidence } = observation;
    const suspected = new Set(data.suspected.map(conceptName).filter(Boolean));
    const understood = new Set(data.understood.map(conceptName).filter(Boolean));
    for (const name of new Set([...suspected, ...understood])) {
      const difficulty = suspected.has(name) && data.error_type !== '분석 근거 부족';
      let card = cards.get(name);
      if (!difficulty && (!card || !understood.has(name))) continue;
      if (!card) {
        card = { name, errors: new Set(), review: new Set(), evidence: new Map(),
          history: [], latest: observation, lastDifficulty: observation, understood: false };
        cards.set(name, card);
      }
      card.latest = observation;
      card.understood = !difficulty;
      card.history.push(observation);
      if (difficulty) {
        card.lastDifficulty = observation;
        card.errors.add(data.error_type);
        data.review.map(conceptName).filter(Boolean).forEach(value => card.review.add(value));
      }
      for (const e of evidence) card.evidence.set(e.message_id, e.quote);
    }
  }
  return [...cards.values()];
}
export type WeakConcept = ReturnType<typeof conceptCards>[number];

const reviewLessons:Record<string,string>={
  통분: String.raw`통분은 분수의 크기를 유지하면서 분모를 같게 만드는 일이에요. 분모가 같아야 같은 크기로 나눈 조각끼리 더할 수 있어요.

분모의 공배수를 고르고, 각 분수의 분자와 분모에 같은 수를 곱해 보세요. 예를 들어 $\frac14+\frac12$에서는 $\frac12$를 $\frac24$로 바꿔요.

**흔한 실수** · 분모만 바꾸거나 분모끼리 더하면 원래 조각의 크기가 달라져요.`,
  분배법칙: String.raw`괄호 바깥의 수를 괄호 안 **각 항**에 곱하는 법칙이에요. 예를 들어 $3(a+2)$를 펼치면 $3a+6$이 돼요.

**흔한 실수** · 첫 항에만 곱하거나 음수를 곱할 때 부호를 빠뜨리지 않도록 해요.`,
  '등식의 성질': '등식의 양쪽에 같은 수를 더하거나 빼도 등호가 유지돼요. 예를 들어 $y+7=10$에서는 양쪽에서 7을 빼면 $y$를 따로 놓을 수 있어요. 한쪽에만 연산하지 않도록 확인해요.',
};

export function conceptLesson(card:WeakConcept) {
  return card.lastDifficulty.data.concept_review ||
    [card.name,...card.review].map(name=>reviewLessons[name]).find(Boolean) || '';
}

export function coreLessons(analyses:Record<number,LearningAnalysis>) {
  const lessons=new Map<string,string>();
  for (const analysis of Object.values(analyses)) {
    for (const name of analysis.core) {
      const label=name.trim();
      if (label && !lessons.has(label)) lessons.set(label,reviewLessons[label]??'');
    }
    if (analysis.concept_review?.trim()) {
      const label=analysis.core.find(name=>name.trim())?.trim()??'문제의 핵심 개념';
      lessons.set(label,analysis.concept_review);
    }
  }
  return lessons;
}

export function selectPacket(messages: Message[], analyses: Record<number, LearningAnalysis>): Packet {
  const observations = verified(messages, analyses);
  const ids = new Set<number>();
  const pairs = messages.filter(m => m.role === 'user');
  function pair(id: number) { if (ids.size < 12) { ids.add(id); ids.add(id + 1); } }
  if (pairs[0]) pair(pairs[0].id);
  for (const m of pairs.slice(-2)) pair(m.id);
  const evidence = observations.filter(a => a.data.error_type !== '분석 근거 부족' && a.data.suspected.length).flatMap(a => a.evidence);
  for (const e of evidence.slice().reverse()) pair(e.message_id);
  for (const m of pairs.slice().reverse()) pair(m.id);
  const sources = messages.filter(m => ids.has(m.id) && m.text && (m.role === 'user' || m.status === 'complete')).map(m => {
    const quote = evidence.find(e => e.message_id === m.id)?.quote;
    const offset = quote ? Math.max(0, m.text.indexOf(quote) - 200) : 0;
    return { id: m.id, role: m.role, text: m.text.slice(offset, offset + 1600) };
  });
  return { sources, evidence: [...new Set(evidence.filter(e => sources.some(s => s.id === e.message_id && s.text.includes(e.quote))).map(e => e.message_id))],
    observations: observations.slice(-6).map(o=>({
      ids:o.evidence.filter(e=>sources.some(s=>s.id===e.message_id && s.text.includes(e.quote))).map(e=>e.message_id).slice(0,12),
      error_type:o.data.error_type,confidence:o.data.confidence,
    })).filter(o=>o.ids.length),
    concepts: [...new Set(observations.flatMap(a => [...a.data.core, ...a.data.review]))].slice(0, 12).map(v => v.slice(0, 80)) };
}
export type Picked = { section: Section; id: number; quote: string };
export function asPassages(picks: Picked[], packet: Packet, messages: Message[]): Passage[] {
  if (!Array.isArray(picks) || picks.length > 8) throw new Error('분석 형식 오류');
  return picks.map(p => {
    const source = packet.sources.find(s => s.id === p.id);
    const msg = messages.find(m => m.id === p.id);
    if (!sections.includes(p.section) || !source || !msg || typeof p.quote !== 'string' || !p.quote.trim()
      || !source.text.includes(p.quote) || (p.section === '첫 어려움' && !packet.evidence.includes(p.id))) throw new Error('근거를 확인하지 못했어요.');
    const start = msg.text.indexOf(p.quote);
    return { section: p.section, id: p.id, start, end: start + p.quote.length };
  });
}
export function mockPicks(packet: Packet): Picked[] {
  const first = packet.sources[0], last = packet.sources.filter(s => s.role === 'tutor').at(-1);
  const attempt = packet.sources.find(s => packet.evidence.includes(s.id));
  const picks: Picked[] = [];
  if (first?.role === 'user') picks.push({ section: '문제의 핵심', id: first.id, quote: first.text.slice(0, 400) });
  if (attempt) picks.push({ section: '첫 어려움', id: attempt.id, quote: attempt.text.slice(0, 400) });
  if (last) picks.push({ section: '풀이 과정', id: last.id, quote: last.text.slice(0, 500) });
  return picks;
}
export function filterNotes(rows: {note: Note; session: Summary}[], query:string, subject:string, state:string, stars:boolean, sort:string) {
  return rows.filter(({note,session}) => (!subject || (session.subject || '미분류') === subject) &&
    (!state || note.state === state) && (!stars || note.favorite) &&
    ((note.title || session.title)+' '+session.concepts).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => sort === '오래된 순' ? a.note.saved-b.note.saved : sort === '최근 복습순'
      ? (b.note.reviewed??0)-(a.note.reviewed??0) || b.note.saved-a.note.saved : b.note.saved-a.note.saved);
}
