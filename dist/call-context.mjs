// Memory belongs to the resident save. Data from the caller is hearsay, never a world fact.
const MAX_RECENT=4,MAX_EPISODES=24,MAX_SELECT=4,MAX_TEXT=220;
const stop=new Set('a the i me you your he his it its in if a am was is be to of at and or have had has this that with we what will so but then remember said ask about like prefer would please told tell think'.split(' '));
const tokens=t=>new Set(String(t).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)?.filter(w=>!stop.has(w))??[]);
const clean=t=>String(t).replace(/[\x00-\x1f\x7f]+/g,' ').trim().slice(0,MAX_TEXT);
const sensitive=t=>/(?:sk-(?:proj-)?[\w-]{12,}|\b(?:pass(?:word|code)|api.?key|access.?token|bank account|social insurance)\b|\b\d{13,19}\b)/i.test(t);
export function memoryFor(s){
 return s.callMemory??=( {next:1,recent:[],episodes:[]} );
}
export function rememberTurn(s,role,value){
 if(!['resident','caller'].includes(role))return false;
 const text=clean(value);if(!text||sensitive(text))return false;
 const m=memoryFor(s),turn={id:'turn-'+m.next++,tick:s.step,role,text};
 m.recent.push(turn);if(m.recent.length>MAX_RECENT)m.recent.shift();
 // Durable facts from the caller are deliberately narrow and source marked.
 if(role==='caller'&&/(?:^|\b)(?:remember|my name is|call me|i (?:like|prefer|live|usually|want)|last time)(?:\b| )/i.test(text)&&!m.episodes.some(e=>e.text===text)){
  m.episodes.push({...turn,source:'caller-heard'});if(m.episodes.length>MAX_EPISODES)m.episodes.shift();
 }
 return true;
}
function observedEpisodes(s){
 return (s.events??[]).filter(e=>['outcome','revision','discovery','memory'].includes(e.kind)&&typeof e.text==='string').slice(0,18).map((e,i)=>({
  id:'room-'+Math.round(e.t*60)+'-'+i,source:'observed-room',tick:Math.round(e.t*60),text:clean(e.text),
 }));
}
export function contextFor(s,input){
 const m=memoryFor(s),q=tokens(input);
 const ranked=[...m.episodes,...observedEpisodes(s)].map(e=>{
  const terms=tokens(e.text);let overlap=0;for(const k of q)if(terms.has(k))overlap++;
  return {e,overlap,score:overlap/(1+Math.sqrt(Math.max(1,terms.size))*.12)+.11/(1+(s.step-e.tick)/1500)};
 }).filter(x=>x.overlap>=1).sort((x,y)=>y.score-x.score||y.e.tick-x.e.tick);
 return {recent:m.recent.slice(-MAX_RECENT).map(({role,text})=>({role,text})),memories:ranked.slice(0,MAX_SELECT).map(({e})=>({id:e.id,source:e.source,text:e.text}))};
}
export function clearCallMemory(s){delete s.callMemory;}

const nouns={apple:/\bapples?\b/i,water:/\b(?:water|glass)\b/i,book:/\b(?:books?|notebook)\b/i,ball:/\bballs?\b/i,chair:/\bchairs?\b/i,bed:/\bbeds?\b/i,lamp:/\b(?:lamps?|lights?)\b/i,cabinet:/\b(?:cabinet|cupboard)\b/i,mirror:/\bmirrors?\b/i};
const pickup=/\b(?:grab|pick\s+up|take|collect|hold)\b/i;
const quote=/“[^”]*”|"[^"]*"|‘[^’]*’|(?:^|\s)'[^']+'(?=\s|$|[.,!?])/g;
const negate=/\b(?:do\s+not|don['’]t|never|must\s+not|shouldn['’]t|not\s+to|no\s+need\s+to)\b/i;
const scenario=/^(?:if\b|imagine\b|suppose\b|hypothetically\b|what\s+(?:would happen\s+)?if\b|what\s+(?:does|did)\b|why\s+did\b)/i;
const report=/\b(?:I|he|she|they|someone|the\s+book)\s+(?:said|says|told|wrote|writes|mentioned)\b/i;
const portable=new Set(['apple','water','ball','book']);
function labelFor(s,id){return s.objects.find(o=>o.id===id)?.label?.toLowerCase()??id;}
function isPortable(s,id){const o=s.objects.find(o=>o.id===id);return portable.has(o?.kind??o?.id);}
function references(s,t){
 const lower=t.toLowerCase(),groups=[];
 for(const [kind,re] of Object.entries(nouns)){
  if(!re.test(t))continue;
  const list=s.objects.filter(o=>o.kind===kind||o.id===kind);
  const qualified=list.filter(o=>{const lab=labelFor(s,o.id);return lab!==kind&&lab!=='glass of water'&&lower.includes(lab);});
  groups.push(...(qualified.length?qualified.map(o=>o.id):list.map(o=>o.id)));
 }
 return [...new Set(groups)];
}
export function resolveCallTurn(s,raw){
 const text=clean(raw),unquoted=text.replace(quote,' ').trim();
 const signalWords=/\b(?:go|walk|turn|switch|find|search|grab|pick|take|eat|drink|open|close|drop|roll|sit|sleep|stop|read|look)\b/i;
 // Never pass these to the legacy command parser. Unclear instructions require clarification.
 if((!unquoted&&text)||scenario.test(unquoted)||((negate.test(unquoted)||report.test(unquoted)||unquoted!==text)&&signalWords.test(text)))
  return {text,kind:'observation',target:null,reply:negate.test(unquoted)?'Okay, I won’t do that.':'Are you asking me to do that, or talking about what might happen?'};
 const active=references(s,unquoted),m=memoryFor(s);
 const prior=Array.isArray(m.focus?.ids)&&s.step-m.focus.tick<60*180?m.focus.ids:[];
 const subjects=active.filter(id=>isPortable(s,id));
 if(subjects.length)m.focus={ids:subjects,tick:s.step};
 if(!pickup.test(unquoted))return {text,kind:'speech',target:active.length===1?active[0]:null};
 const candidates=subjects.length?subjects:prior.filter(id=>isPortable(s,id));
 if(candidates.length!==1){
  const labels=candidates.map(id=>labelFor(s,id));
  return {text,kind:'clarify',target:null,reply:labels.length?('Which should I pick up: '+labels.join(' or ')+'?'):'Which object should I pick up?'};
 }
 const target=candidates[0];
 return {text,kind:'pickup',target,request:'pick up the '+target};
}

// The resident can model what he relayed through the computer. He cannot infer
// what the outside observer saw from its orbit camera, or what the caller believed.
export function noteKnownToCaller(s,objectId,observationId){
 if(s.call?.phase!=='answered'||!s.objects.some(o=>o.id===objectId)||typeof observationId!=='string'||!observationId)return false;
 const m=memoryFor(s);m.relayed??={};
 m.relayed[objectId]={observationId:observationId.slice(0,96),tick:s.step,source:'resident-told-caller',acknowledgment:false};
 const ids=Object.keys(m.relayed);if(ids.length>20)delete m.relayed[ids[0]];
 return true;
}
export function believedCallerKnowledge(s,objectId,observationId){
 const k=memoryFor(s).relayed?.[objectId];
 if(!k||k.observationId!==observationId)return {status:'unknown',reason:'The resident has no evidence the caller learned this observation.'};
 return {status:'told',reason:'The resident relayed this on a call, but does not know what the caller concluded.'};
}
