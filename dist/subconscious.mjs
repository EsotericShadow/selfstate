// The resident's subconscious train of thought.
// Every 6 simulation steps (0.1 s of sim time at 60 Hz) attention settles on one concern and
// leaves a short fragment. It runs locally and never calls a model. Concerns come only from what
// he can know: his drives, his own intention, his senses, and the call he is on.
// Salience pulls attention; inhibition of return and habituation keep it moving, so the train
// drifts across concerns instead of fixing on one.
export const SUB_STEP=6;
const TRACE_MAX=600, SAVE_TRACE=200, FRAGMENT_MAX=64;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const num=x=>Number.isFinite(x)?x:0;
// Deterministic jitter in [0,1) from a step number, so runs and tests repeat exactly.
const jitter=n=>{let h=(n|0)^0x9e3779b9;h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);return ((h^(h>>>16))>>>0)/4294967296;};
const pick=(list,n)=>list[Math.floor(jitter(n)*list.length)%list.length];

const DRIVES=[
 ['thirst','body',[['a little dry','mouth is dry'],['thirsty','could use some water','need a drink'],['really thirsty','need water now','throat is parched']],['thirst easing','better, not so dry']],
 ['hunger','body',[['a bit peckish','could eat'],['hungry','stomach is empty','need something to eat'],['starving','have to eat','so hungry']],['less hungry now','that helped']],
 ['fatigue','body',[['a little tired','eyes heavy'],['tired','want to lie down','slowing down'],['exhausted','can barely stay up','need sleep']],['rested','less tired']],
 ['bladder','apartment',[['washroom soon','need to go soon'],['really need the washroom','should go'],['have to go now','can’t wait much longer']],['relieved','better']],
 ['stress','apartment',[['a bit tense','something feels off'],['on edge','uneasy','tight in the chest'],['wound tight','can’t settle']],['loosening up','calmer']],
 ['boredom','apartment',[['nothing much going on','quiet'],['bored','same four walls','need something to do'],['so bored','going stir crazy']],['that was something','less bored']],
];
const DOING={
 idle:['just looking around','standing here','quiet moment'],washroom:['washroom','washing up'],
 eat:['the apple','eating'],drink:['water','drinking'],sit:['the chair','sitting down'],
 sleep:['bed','lying down'],read:['the notebook','reading'],sketch:['the notebook','sketching'],
 roll:['the ball','rolling the ball'],switch:['the lamp','the switch'],open:['the cabinet','opening it'],
 close:['the cabinet','closing it'],mirror:['the mirror','my face'],inspect:['look closer','looking'],
 find:['where is it','searching'],pickup:['grab it','got it'],carry:['carrying it','holding it'],
 drop:['put it down','setting it down'],restore:['put it back','putting it back'],answer:['the computer','answering'],
};
const going=['keep going','almost there','that way','on my way'];
const hands=new Set(['interact','grasp','withdraw']);

function restore(saved){
 if(!saved||typeof saved!=='object'||saved.v!==1)return null;
 const trace=Array.isArray(saved.trace)?saved.trace.filter(t=>t&&typeof t.text==='string'&&Number.isFinite(t.step)).slice(-SAVE_TRACE).map(t=>({step:t.step,key:String(t.key??''),text:t.text.slice(0,FRAGMENT_MAX)})):[];
 const obj=o=>o&&typeof o==='object'?Object.fromEntries(Object.entries(o).filter(([,v])=>Number.isFinite(v))):{};
 return {v:1,seq:num(saved.seq),lastStep:num(saved.lastStep),inhibit:obj(saved.inhibit),habit:obj(saved.habit),prev:obj(saved.prev),trace,percepts:{},lastCaller:null};
}

export function createSubconscious(saved=null){
 const st=restore(saved)??{v:1,seq:0,lastStep:-1,inhibit:{},habit:{},prev:{},trace:[],percepts:{},lastCaller:null};
 // Sensory frames arrive from the same stream that feeds his dialogue (already reduced to his senses).
 function perceive(frame){
  const tick=num(frame?.tick);
  for(const v of (frame?.vision??[]).slice(0,12)){
   const p=v?.xyz;if(!Array.isArray(p)||p.length!==3||!Number.isFinite(v.confidence)||v.confidence<.12)continue;
   const d=Math.hypot(p[0],p[1],p[2]);
   const text='something '+(Math.abs(p[0])<.15*Math.max(1,d)?'ahead':p[0]<0?'to my left':'to my right')+', '+(d<1?'close':d<3?'a few steps away':'farther off');
   const k='vision:'+text,prev=st.percepts[k];
   st.percepts[k]={tick,sense:'vision',strength:Math.max(clamp(v.confidence),prev&&prev.tick===tick?prev.strength:0),text,weight:.6};
  }
  for(const h of (frame?.hear??[]).slice(0,1)){
   if(!Number.isFinite(h?.level)||!Number.isFinite(h?.confidence))continue;
   const where=h.confidence<.35||h.bearing==='unknown'?'':h.bearing==='near-center'?' close by':' to my '+h.bearing;
   st.percepts.hearing={tick,sense:'hear',weight:.95,strength:clamp(h.level*.6+h.confidence*.4),text:(h.level>.66?'a loud sound':h.level>.33?'a sound':'a faint sound')+where};
  }
  for(const t of (frame?.touch??[]).slice(0,8)){
   if(typeof t?.region!=='string'||!Number.isFinite(t.strength)||t.strength<.05)continue;
   const region=t.region.replace(/\.(?:dip|pip|mcp|cmc|ip)$/,' knuckle').replace(/\.tip(?:-left|-right)?$/,' fingertip').replace(/[.-]/g,' ');
   const expected=/(?:sole|heel|toes|foot)/.test(t.region);
   st.percepts['touch:'+t.region]={tick,sense:'touch',strength:clamp(t.strength),text:(t.strength>.6?'pressing on my ':'touch on my ')+region,weight:expected?.3:.85};
  }
  const TTL={vision:60,hear:90,touch:15};
  for(const [k,p] of Object.entries(st.percepts))if(tick-p.tick>TTL[p.sense])delete st.percepts[k];
 }
 function hearCaller(text){if(typeof text==='string'&&text.trim())st.lastCaller={text:text.trim().split(/\s+/).slice(0,6).join(' '),age:0};}

 function concerns(s){
  const out=[], body=s.body??{}, ap=s.apartment??{}, step=num(s.step), asleep=body.pose==='sleep';
  for(const [k,src,up,down] of DRIVES){
   const v=clamp(num((src==='body'?body:ap)[k])), before=Number.isFinite(st.prev[k])?st.prev[k]:v, trend=v-before;
   st.prev[k]=before+(v-before)*.2;
   if(v<.3&&trend>-.004)continue;
   const falling=trend<-.004;
   const text=falling?pick(down,(step>>5)+k.length):pick(up[v>.75?2:v>.5?1:0],(step>>6)+k.length);
   out.push({key:'drive:'+k,salience:(asleep?.35:1)*(v*v*1.25+Math.min(.5,Math.abs(trend)*35)),text});
  }
  const a=s.action??{};
  if(asleep)out.push({key:'dream',salience:.42,text:pick(['drifting','warm and heavy','somewhere quiet','half a dream','breathing slow'],step>>5)});
  else if(DOING[a.kind]){
   const [thing,act]=DOING[a.kind];
   const text=a.kind==='idle'?pick(DOING.idle,step>>6):hands.has(a.phase)?act:pick([thing,thing+', '+pick(going,step>>4)],step>>3);
   out.push({key:'doing:'+a.kind,salience:.5,text});
  }
  for(const [k,p] of Object.entries(st.percepts)){
   const habit=num(st.habit[k]);
   out.push({key:k,salience:(asleep?.4:1)*p.strength*(1-habit)*(p.weight??.8),text:p.text,percept:true});
  }
  const phase=s.call?.phase;
  if(phase==='ringing')out.push({key:'call:ring',salience:asleep?.55:1.3,text:pick(['the computer is ringing','someone is calling','ringing, get to it'],step>>4)});
  if(phase==='answered')out.push({key:'call:on',salience:.42,text:pick(['someone on the line','they can see me','talking to someone'],step>>5)});
  if(st.lastCaller&&st.lastCaller.age<300)out.push({key:'call:heard',salience:.75*(1-st.lastCaller.age/300),text:'they said: '+st.lastCaller.text});
  if(s.room&&s.room.lamp===false&&!asleep)out.push({key:'dim',salience:.16,text:'dim in here'});
  const br=num(body.breathRate);
  if(br>22)out.push({key:'breath',salience:clamp((br-22)/14),text:'breathing hard'});
  return out;
 }

 // One 0.1 s beat: pick the strongest uninhibited concern and leave a fragment.
 function beat(s){
  const list=concerns(s), step=num(s.step);
  for(const k of Object.keys(st.inhibit)){st.inhibit[k]*=.93;if(st.inhibit[k]<.01)delete st.inhibit[k];}
  for(const k of Object.keys(st.habit)){st.habit[k]*=st.percepts[k]?.997:.97;if(st.habit[k]<.01)delete st.habit[k];}
  if(st.lastCaller)st.lastCaller.age++;
  st.seq++;
  if(!list.length)return null;
  let best=null,score=-1;
  list.forEach((c,i)=>{const v=c.salience*(1-num(st.inhibit[c.key]))+jitter(st.seq*31+i)*.08;if(v>score){score=v;best=c;}});
  st.inhibit[best.key]=Math.min(.95,num(st.inhibit[best.key])+.35);
  if(best.percept)st.habit[best.key]=Math.min(.9,num(st.habit[best.key])+.15);
  const text=best.text.slice(0,FRAGMENT_MAX), last=st.trace[st.trace.length-1];
  const fragment={step,key:best.key,text,salience:Math.round(best.salience*100)/100};
  if(!last||last.text!==text){st.trace.push({step,key:best.key,text});if(st.trace.length>TRACE_MAX)st.trace.shift();}
  return fragment;
 }
 // Called with the simulation after it steps; runs one beat per 0.1 s of sim time that has passed.
 function tick(s){
  const step=num(s.step);
  if(st.lastStep<0||step<st.lastStep){st.lastStep=step-SUB_STEP;}
  let out=null,n=0;
  while(step-st.lastStep>=SUB_STEP&&n<4){st.lastStep+=SUB_STEP;out=beat(s)??out;n++;}
  if(step-st.lastStep>=SUB_STEP)st.lastStep=step-(step%SUB_STEP);
  return out;
 }
 const recent=(n=8)=>st.trace.slice(-n).map(t=>t.text);
 const state=()=>({v:1,seq:st.seq,lastStep:st.lastStep,inhibit:{...st.inhibit},habit:{...st.habit},prev:{...st.prev},trace:st.trace.slice(-SAVE_TRACE)});
 return {perceive,hearCaller,tick,recent,state,trace:()=>st.trace.slice()};
}
