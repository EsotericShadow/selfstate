// Room 01's caller hears only text. This module has no simulator, persistence,
// tool, provider, voice, or motor dependency. The adapter supplying samples is a
// trusted boundary: do not route raw world objects, debug data, or legacy beliefs.
const MAX_QUESTION=240, MAX_REPLY=300, MAX_OBS=32, MAX_TRACE=12, MAX_CONTEXT=6;
const MAX_FRAME=Object.freeze({vision:12,touch:8,self:8,hear:1});
const TTL=Object.freeze({vision:60,touch:15,self:120,hear:90});
const RECALL_TICKS=60*60*5;
const modes=['vision','touch','self','hear'];
const selfKinds=new Set(['hunger','thirst','fatigue','breath','balance','proprioception','effort','temperature']);
const central=/^(head\.(scalp|back|temple)|face\.(forehead|nose|mouth-chin)|neck\.(front|back)|torso)$/;
const lateral=/^(left|right)\.(ear|eye-area|cheek-jaw|shoulder|upper-arm|elbow|forearm(\.[a-z-]{1,15})?|wrist|hand\.(palm|back)|chest|upper-back|ribs|abdomen|lower-back|flank|pelvis|hips-glutes|thigh\.(front|back)|knee\.(front|back)|shin|calf|ankle|toes|heel|sole|foot\.top|(?:thumb|index|middle|ring|little)\.(?:tip(?:-left|-right)?|mcp|pip|dip|cmc|ip))$/;
const unknown='I don’t have enough sensory evidence to tell.';
const freeze=Object.freeze;
const sensitive=t=>/(?:sk-(?:proj-)?[\w-]{12,}|\b(?:pass(?:word|code)|api.?key|access.?token|bank account|social insurance)\b|\b\d{13,19}\b)/i.test(t);
const clean=(v,max)=>typeof v==='string'?v.slice(0,max+1).replace(/[\x00-\x1f\x7f\u202A-\u202E\u2066-\u2069]/g,' ').trim().slice(0,max):'';
const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
const tickOK=x=>Number.isSafeInteger(x)&&x>=0;
const intensity=x=>x>=.72?'strong':x>=.33?'moderate':'faint';
const level=x=>x>=.71?'high':x>=.34?'moderate':'low';
const regionText=r=>r.replace(/\.(?:dip|pip|mcp|cmc|ip)$/,' knuckle').replace(/\.tip(?:-left|-right)?$/,' fingertip').replace(/[.-]/g,' ');
const digest=(mode,s)=>{
 if(!s||typeof s!=='object')return null;
 if(mode==='vision'){
  const p=s.xyz;
  if(!Number.isInteger(s.channel)||s.channel<0||s.channel>=64||!Array.isArray(p)||p.length!==3||
     !p.every(n=>Number.isFinite(n)&&Math.abs(n)<=20)||p[2]<0||!unit(s.confidence)||s.confidence<.12||
     !Number.isFinite(s.precision)||s.precision<.025||s.precision>1)return null;
  const distance=Math.hypot(...p);
  if(distance<.03||distance>20.01)return null;
  return {key:'vision:'+s.channel,rank:s.confidence,data:{direction:Math.abs(p[0])<.15?'ahead':p[0]<0?'to my left':'to my right',
    range:distance<1?'nearby':distance<3?'a short distance away':'farther away',
    confidence:level(s.confidence)}};
 }
 if(mode==='touch'){
  const r=s.region;
  if(typeof r!=='string'||r.length>56||!(central.test(r)||lateral.test(r))||
     !['solver','body-sensor'].includes(s.source)||!unit(s.strength)||s.strength<.05)return null;
  return {key:'touch:'+r,rank:s.strength,data:{region:regionText(r),intensity:intensity(s.strength)}};
 }
 if(mode==='hear'){
  if(!['left','right','near-center','unknown'].includes(s.bearing)||!unit(s.level)||!unit(s.confidence))return null;
  return {key:'hearing',rank:s.confidence,data:{direction:s.confidence<.35||s.bearing==='unknown'?'':s.bearing==='near-center'?' near the center':' to my '+s.bearing,intensity:intensity(s.level)}};
 }
 if(!selfKinds.has(s.channel)||!unit(s.level))return null;
 return {key:'self:'+s.channel,rank:s.level,data:{signal:s.channel,level:level(s.level)}};
};
function authored(ev){
 const recalled=ev.status==='recalled';
 if(ev.sense==='vision')return recalled?`I remember a shape ${ev.direction}, ${ev.range}. I can’t tell if it’s still there.`:
  `${ev.confidence==='low'?'I think I can make out':'I can make out'} a shape ${ev.direction}, ${ev.range}. I can’t identify it yet.`;
 if(ev.sense==='touch')return recalled?`I remember a ${ev.intensity} sensation on my ${ev.region}.`:
  `I feel a ${ev.intensity} sensation on my ${ev.region}.`;
 if(ev.sense==='hear')return recalled?`I remember hearing a ${ev.intensity} sound${ev.direction}.`:`I heard a ${ev.intensity} sound${ev.direction}.`;
 const signals={hunger:'hunger',thirst:'thirst',fatigue:'fatigue',breath:'breathing effort',balance:'balance signal',proprioception:'joint position signal',effort:'physical effort',temperature:'temperature signal'};
 return recalled?`I remember my ${signals[ev.signal]} being ${ev.level}.`:`My ${signals[ev.signal]} feels ${ev.level}.`;
}
function preferred(question){
 if(/\b(?:hear|heard|hearing|noise|sound|footsteps?)\b/i.test(question))return ['hear',null];
 if(/\b(?:touch|pressure|slip|hurt|finger|knuckle|forearm|heel|back)\b/i.test(question))return ['touch',null];
 const body=question.toLowerCase().match(/\b(thirsty|hungry|tired|thirst|hunger|fatigue|breath|balance|effort|temperature)\b/);
 if(body)return ['self',({thirsty:'thirst',hungry:'hunger',tired:'fatigue'})[body[1]]??body[1]];
 if(/\b(?:see|look|visible|where|shape)\b/i.test(question))return ['vision',null];
 return [null,null];
}
function freezeOutput(text,source,ids=[]){return freeze({text,source,live:false,evidenceIds:freeze([...ids])});}
function validateAnswer(result,evidence){
 if(!result||typeof result!=='object'||Object.getPrototypeOf(result)!==Object.prototype)return null;
 const descriptors=Object.getOwnPropertyDescriptors(result),keys=Reflect.ownKeys(descriptors);
 if(keys.length!==2||!Object.hasOwn(descriptors.reply??{},'value')||!Object.hasOwn(descriptors.evidenceIds??{},'value'))return null;
 const raw=descriptors.reply.value,ids=descriptors.evidenceIds.value;
 if(typeof raw!=='string'||raw.length>MAX_REPLY||sensitive(raw)||/[<>]/.test(raw)||/(?:https?:\/\/|data:|javascript:)/i.test(raw)||
    !Array.isArray(ids)||ids.length<1||ids.length>3||new Set(ids).size!==ids.length||
    !ids.every(id=>typeof id==='string'&&evidence.some(x=>x.id===id)))return null;
 const text=clean(raw,MAX_REPLY);return text?freezeOutput(text,'injected-preview',ids):null;
}
export function createSensoryDialogue({generate=null,timeoutMs=650,maxGeneratedTurns=12}={}){
 if(generate!==null&&typeof generate!=='function')throw TypeError('Expected a generator function');
 if(!Number.isInteger(timeoutMs)||timeoutMs<10||timeoutMs>3000||
    !Number.isInteger(maxGeneratedTurns)||maxGeneratedTurns<0||maxGeneratedTurns>32)throw RangeError('Invalid dialogue bounds');
 const history=[],privateOnly=[],latest=new Map();
 let serial=0,last=-1,used=0,busy=false;
 const note=(tick,text)=>{
  privateOnly.push(freeze({channel:'private-diagnostic',tick,text}));
  if(privateOnly.length>MAX_TRACE)privateOnly.shift();
 };
 const check=tick=>{if(!tickOK(tick)||tick<last)throw RangeError('Expected an ordered simulation tick');};
 function observe(frame){
  const tick=frame?.tick;check(tick);
  for(const mode of modes)if(frame[mode]!==undefined&&(!Array.isArray(frame[mode])||frame[mode].length>MAX_FRAME[mode]))
   throw RangeError('Too many '+mode+' samples');
  last=tick;
  let count=0;
  for(const mode of modes){
   if(frame[mode]===undefined)continue;
   const unique=new Map();
   for(const input of frame[mode]){
    const x=digest(mode,input);
    if(x&&(!unique.has(x.key)||x.rank>unique.get(x.key).rank))unique.set(x.key,x);
   }
   const list=[];
   for(const x of unique.values()){
    const row=freeze({id:'sense-'+(++serial),key:x.key,tick,sense:mode,rank:x.rank,data:freeze(x.data)});
    history.push(row);list.push(row);count++;
    if(history.length>MAX_OBS)history.shift();
   }
   latest.set(mode,list);
  }
  if(count)note(tick,'Recorded '+count+' sensory sample'+(count===1?'':'s')+'.');
  return count;
 }
 function context(question,tick){
  const [want,wantSignal]=preferred(question),chosen=new Map();
  const matches=x=>(want===null||x.sense===want)&&(!wantSignal||x.data.signal===wantSignal);
  const live=[...latest.values()].flat().filter(x=>matches(x)&&tick-x.tick<=TTL[x.sense]);
  for(const x of live)chosen.set(x.key,{x,status:'perceived'});
  for(let i=history.length-1;i>=0;i--){
   const x=history[i];
   if(matches(x)&&tick-x.tick<=RECALL_TICKS&&!chosen.has(x.key))chosen.set(x.key,{x,status:'recalled'});
  }
  return freeze([...chosen.values()].sort((a,b)=>Number(b.status==='perceived')-Number(a.status==='perceived')||
   b.x.tick-a.x.tick||b.x.rank-a.x.rank).slice(0,MAX_CONTEXT).map(({x,status})=>freeze({id:x.id,sense:x.sense,status,...x.data})));
 }
 async function reply(input,{tick=Math.max(0,last)}={}){
  check(tick);last=tick;
  const question=clean(input,MAX_QUESTION);
  if(!question||sensitive(typeof input==='string'?input.slice(0,MAX_QUESTION):''))
   return freezeOutput('I can’t use that in this call.','local-preview');
  const evidence=context(question,tick);
  if(!evidence.length)return freezeOutput(unknown,'local-preview');
  const fallback=()=>freezeOutput(authored(evidence[0]),'local-preview',[evidence[0].id]);
  if(!generate||busy||used>=maxGeneratedTurns)return fallback();
  used++;busy=true;
  const controller=new AbortController();
  let timer;
  // An uncooperative adapter cannot overlap further calls after timeout.
  const producer=Promise.resolve().then(()=>generate(freeze({question,evidence,signal:controller.signal,
   outputContract:'Return only {reply:string,evidenceIds:string[]}. Use only supplied evidence; remembered is not current. No tools or commands.'}))).then(
   result=>{busy=false;return validateAnswer(result,evidence);},
   ()=>{busy=false;return null;});
  const timeout=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},timeoutMs);});
  try{
   const result=await Promise.race([producer,timeout]);
   if(!result)note(tick,'Dialogue preview fell back to observed evidence.');
   return result??fallback();
  }catch{
   note(tick,'Dialogue preview rejected an invalid response.');
   return fallback();
  }finally{clearTimeout(timer);}
 }
 // Everything he currently senses or recently sensed, across all senses (for the mind link and his thoughts).
 const snapshot=tick=>context('',Number.isFinite(tick)?tick:Math.max(0,last));
 return freeze({observe,reply,snapshot,privateTrace:()=>freeze([...privateOnly])});
}
