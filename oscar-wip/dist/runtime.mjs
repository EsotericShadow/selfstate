// His life, without a browser. Runs in Node on the Mac (serve.mjs hosts it) and owns everything that
// changes him: the 60 Hz sim and trained controller, his touch body and senses, his 10 Hz subconscious,
// model-written thoughts, calls and the talk pipeline, interventions, and what gets saved.
// Every screen (the Mac's browser, your phone) is a window onto this one runtime.
import * as lifeAPI from './life.mjs';
import {apartment} from './apartment-state.mjs';
import {tickBrain} from './learned-resident.mjs';
import {bodySystems} from './embodied-state.mjs';
import {Interior} from './perception.mjs';
import {createSensoryStream} from './sensory-stream.mjs';
import {createSensoryDialogue} from './sensory-dialogue.mjs';
import {fingerLandmarks} from './resident-landmarks.mjs';
import {useTouchBody} from './body-nerves.mjs';
import {createSubconscious} from './subconscious.mjs';
import {bodyWords} from './mind.mjs';
import {rememberTurn,contextFor,resolveCallTurn,clearCallMemory,noteKnownToCaller} from './call-context.mjs';
import {createPlanBroker,isPlanInterruption} from './plan-broker.mjs';
const {newLife,stepLife,interveneLife,exportLife,importLife}=lifeAPI;

// What he is doing, in the words a visitor would use (shared with the viewer's presence line).
const DOING={
 idle:['taking in the room','taking in the room'],washroom:['in the washroom','heading to the washroom'],
 eat:['eating the apple','going for the apple'],drink:['having a drink of water','going for his water'],
 sit:['sitting in the chair','heading for the chair'],sleep:['asleep','heading to bed'],
 read:['reading his notebook','going for his notebook'],sketch:['sketching in his notebook','going for his notebook'],
 roll:['rolling the ball','going for the ball'],switch:['at the lamp','heading for the lamp'],
 open:['opening the cabinet','heading for the cabinet'],close:['closing the cabinet','heading for the cabinet'],
 mirror:['looking in the mirror','heading for the mirror'],inspect:['looking over the {t}','heading for the {t}'],
 find:['looking for the {t}','looking for the {t}'],pickup:['picking up the {t}','going for the {t}'],
 carry:['carrying the {t}','carrying the {t}'],drop:['putting the {t} down','putting the {t} down'],
 restore:['putting the {t} back','putting the {t} back'],answer:['answering his computer','walking to his computer'],
};
const HANDS=new Set(['interact','grasp','withdraw']);
export const callAnswered=s=>s.call?.phase==='answered';
function nearComputer(s){const c=s.objects?.find(o=>o.kind==='computer');return !!c&&Math.hypot(c.x-s.body.x,c.z-s.body.z)<1.4;}
export function activityPhrase(s){
 const a=s.action??{},b=s.body??{};
 const label=String(s.objects?.find(o=>o.id===a.target)?.label??a.target??'something').toLowerCase();
 if(b.pose==='sleep')return 'asleep';
 if(callAnswered(s)&&a.kind==='idle'&&nearComputer(s))return 'at his computer, on the call with you';
 if(a.kind==='idle'&&b.pose==='sit')return 'sitting in the chair';
 if(DOING[a.kind])return DOING[a.kind][HANDS.has(a.phase)||a.kind==='idle'?0:1].replace('{t}',label);
 return 'busy with '+String(a.kind??'something');
}
const TICK_MS=1000/60;
const clampN=(x,a,b)=>Math.min(b,Math.max(a,x));

// mind: {status:{state}, thoughts:boolean, think(packet)->Promise<string|null>, reply(packet)->Promise<{reply,evidenceIds}|null>}
export function createRuntime({state=null,saved=null,weights=null,touch=null,mind=null,clock=()=>Date.now()}={}){
 let s=state??newLife(),paused=false,fresh=!state;
 if(touch)useTouchBody(touch);
 const listeners=new Set();
 const emit=(type,data)=>{for(const f of listeners)try{f(type,data);}catch{}};
 let chat=Array.isArray(saved?.chat)?saved.chat.slice(-30):[];

 // ---- senses ----
 let interior=null,dialogue=null,stream=null,sensorOwner=null;
 function ensureSensors(){
  if(!touch)return false;
  if(sensorOwner!==s){
   sensorOwner=s;interior=new Interior({landmarks:{body:touch.landmarks,fingers:fingerLandmarks()}});
   dialogue=createSensoryDialogue();
   // The subconscious perceives the same reduced frames as his dialogue, nothing more.
   stream=createSensoryStream({interior,dialogue:{observe:f=>{sub.perceive(f);return dialogue.observe(f);}}});
  }
  return true;
 }
 const sensorOptions={
  onContacts(packets){if(ensureSensors())stream.contacts(s,packets);},
  onBodySignals(frame){if(ensureSensors())stream.sample(s,frame);}
 };

 // ---- mind: constant subconscious, model-written foreground thoughts ----
 let sub=createSubconscious(saved?.subconscious??null);
 let thoughts=(saved?.thoughts??[]).filter(t=>t&&typeof t.text==='string').slice(-20);
 let lastThoughtAt=0,lastActionKey=null,lastCallPhase=null;
 const thinkPrev={},thoughtTopics=new Map();
 function situation(){
  const lamp=s.room?.lamp!==false,day=.5+.5*Math.sin(.92+(s.step??0)/10800*Math.PI*2),phase=s.call?.phase;
  return {doing:activityPhrase(s),why:String(s.action?.why??''),body:bodyWords(s,thinkPrev),
   senses:(dialogue?.snapshot(s.step)??[]).map(e=>({...e})),
   surroundings:(lamp?'lamp on':'lamp off')+', '+(day>.6?'daylight in the window':day>.25?'dim light outside':'dark outside'),
   call:phase==='answered'?'on a video call with someone':phase==='ringing'?'his computer is ringing':'no call'};
 }
 function onFragment(f,now){
  const actKey=(s.action?.kind??'')+':'+(s.action?.target??''),phase=s.call?.phase??'';
  let trigger=null;
  if(lastActionKey!==null&&actKey!==lastActionKey)trigger='he has started: '+activityPhrase(s);
  else if(lastCallPhase!==null&&phase!==lastCallPhase)trigger=phase==='ringing'?'his computer started ringing':phase==='answered'?'he picked up a call':'the call ended';
  else if(lastActionKey===null)trigger='he is '+activityPhrase(s);
  else if(f.salience>=.75&&now-(thoughtTopics.get(f.key)??-1e9)>25000)trigger='his attention caught: '+f.text;
  else if(now-lastThoughtAt>40000)trigger='a quiet moment';
  lastActionKey=actKey;lastCallPhase=phase;
  if(!trigger||now-lastThoughtAt<6000||!mind||mind.status?.state!=='ready'||mind.thoughts===false)return;
  lastThoughtAt=now;thoughtTopics.set(f.key,now);
  const owner=s,packet={...situation(),train:sub.recent(12),previous:thoughts.slice(-3).map(t=>t.text),trigger};
  void mind.think(packet).then(text=>{
   if(!text||owner!==s)return;
   thoughts.push({text,step:s.step,at:clock()});if(thoughts.length>20)thoughts.shift();
   emit('thought',{text});
  }).catch(()=>{});
 }

 // ---- calls and talk ----
 function respond(text,announce=false){
  const str=String(text??'').trim().slice(0,450);if(!str)return;
  const from=s.identity?.name??'Resident';
  chat.push({from,text:str,at:clock()});if(chat.length>30)chat.shift();
  if(callAnswered(s))rememberTurn(s,'resident',str);
  emit('reply',{text:str,announce,from});
 }
 let brokerCall=null,boundCallId=null,engineLink=null,lastOutcomeTick=-1,callPhase=null,autonomousSeen=null;
 const broker=createPlanBroker({
  isCallCurrent:token=>callAnswered(s)&&token===brokerCall&&s.call.id===boundCallId,
  validateProposal:p=>p.kind==='stop'||s.objects.some(o=>o.id===p.target),
  applyProposal:(p,c)=>{
   const kind=p.kind==='release'?'drop':p.kind==='hold'?'pickup':p.kind;
   const payload={kind,target:p.target,source:'call',callId:s.call.id,requestId:c.inputId,...(kind==='switch'?{on:p.setting==='on'}:{})};
   const r=lifeAPI.requestLifePlan(s,payload);
   if(r.text)respond(r.text);
   if(r.ok)engineLink={token:c.plan,serial:r.serial,call:s.call.id};
   return r.ok===true||r.deferred===true;
  },
  onInvalidate:({plan})=>{
   if(engineLink?.token!==plan)return;
   if(s.plan?.serial===engineLink.serial&&callAnswered(s)&&s.call.id===engineLink.call)lifeAPI.requestLifePlan(s,{kind:'stop',source:'call',callId:s.call.id});
   engineLink=null;
  },
  onReply:line=>respond(line),
  onUnavailable:()=>respond('I lost that part of the call. I’m still here.'),
 });
 function chooseLocal(resolved,raw){
  if(resolved.kind==='pickup')return {kind:'pickup',target:resolved.target,setting:null};
  const t=raw.toLowerCase().replace(/^(?:(?:please|can you|could you|would you|will you)\s+)+/,'');
  for(const [re,kind,target] of [
   [/^(stop|cancel|wait)\b/,'stop',null],[/^(drop|release|put down|set down|let go)\b/,'release',s.custody?.holding?.object],
   [/^(eat|bite)\b.*\bapple\b/,'eat','apple'],[/^(drink|sip)\b.*\b(water|glass)\b/,'drink','water'],
   [/^(sit|take a seat)\b/,'sit','chair'],[/^(sleep|lie down|go to bed)\b/,'sleep','bed'],
   [/^(turn|switch)\b.*\b(lamp|light)\b/,'switch','lamp'],[/^open\b.*\bcabinet\b/,'open','cabinet'],
   [/^(close|shut)\b.*\bcabinet\b/,'close','cabinet'],[/^(look|inspect)\b.*\bmirror\b/,'mirror','mirror'],
   [/^read\b.*\b(book|notebook)\b/,'read','book'],[/^roll\b.*\bball\b/,'roll','ball'],
   [/^(find|search for|look for)\b.*\b(apples?|water|glass)\b/,'find',/apple/.test(t)?'apple':'water'],
  ]){
   if(re.test(t)&&(kind==='stop'||target))return {kind,target,setting:kind==='switch'?(/\boff\b/.test(t)?'off':'on'):null};
  }
  return null;
 }
 function talk(text,source='caller-text'){
  text=String(text??'').trim().slice(0,500);if(!text)return {ok:false};
  if(!callAnswered(s)||!brokerCall)return {ok:false,message:'Call the resident first.'};
  chat.push({from:'You',text,at:clock()});if(chat.length>30)chat.shift();emit('chat',{from:'You',text});
  const resolved=resolveCallTurn(s,text),ctx=contextFor(s,text);
  rememberTurn(s,'caller',text);
  sub.hearCaller(text);
  // Add the incoming words to the answered call without passing them to a world-action interpreter.
  const heard=lifeAPI.deliverCallText(s,text);
  if(!heard.ok)return {ok:false};
  if(isPlanInterruption(text))s.call.suggestion=null;
  if(isPlanInterruption(text)&&!/^(?:please\s+)?(?:stop|cancel|wait)\b/i.test(text))broker.interruptPlan(brokerCall);
  const p=chooseLocal(resolved,text),held=s.custody?.holding?.object;
  const drop=/^(?:please\s+)?(?:put|set)\s+(?:it|that object)\s+down[.!?]*$/i.test(text)&&held?{kind:'release',target:held,setting:null}:null;
  const proposal=['clarify','observation'].includes(resolved.kind)?null:p??drop;
  const bounded=resolved.kind==='pickup'&&proposal?resolved.request:drop?'put down the '+held:text;
  const replyText=resolved.reply??(/\b(remember|recall|last time)\b/i.test(text)&&ctx.memories.length?'I remember '+ctx.memories[0].text:heard.text);
  const inputId=broker.nextInputId(brokerCall);
  const sensoryQuestion=(/[?]|^(?:where|what|do|can|how|did)\b/i.test(text))&&
   /\b(?:see|visible|look|shape|hear|heard|hearing|noise|sound|footsteps?|touch|pressure|feel|hurt|forearm|finger|heel|breath|thirst|thirsty|fatigue|hunger|hungry|tired)\b/i.test(text);
  const callerDialogue=dialogue,turnTick=s.step;
  const queued=broker.submit({call:brokerCall,inputId,source,text:bounded,resolve:async()=>{
   if(proposal)return {proposal};
   // Clarifications and refusals stay with the local resolver; everything else is written by the model
   // from what he senses and remembers, with the old local replies as the fallback.
   if(resolved.reply)return {reply:resolved.reply};
   const live=mind&&mind.status?.state==='ready'?await mind.reply({...situation(),heard:text,turns:ctx.recent,memories:ctx.memories.map(m=>({id:m.id,text:m.text}))}).catch(()=>null):null;
   if(live?.reply)return {reply:live.reply};
   if(sensoryQuestion&&callerDialogue)return {reply:(await callerDialogue.reply(text,{tick:Math.max(turnTick,s.step)})).text};
   return {reply:replyText};
  }});
  void queued.done.then(r=>{if(r.status==='proposal-rejected'&&callAnswered(s)&&r.plan?.callId===brokerCall?.id)respond('I couldn’t safely interpret that action.');});
  return {ok:true};
 }
 // Call phase changes: open or close the plan broker's call, tell viewers.
 function syncCall(){
  const mode=s.call?.phase??'ended';
  if(mode===callPhase)return;
  const was=callPhase;callPhase=mode;
  if(mode!=='answered'&&brokerCall){broker.endCall(brokerCall);brokerCall=null;boundCallId=null;}
  if(mode==='answered'){boundCallId=s.call.id;brokerCall=broker.beginCall();}
  if(was!==null)emit('call',{phase:mode,was});
 }
 function afterTicks(){
  syncCall();
  const outcome=s.cognition?.outcome;
  if(engineLink&&outcome?.serial===engineLink.serial&&outcome.tick!==lastOutcomeTick){
   lastOutcomeTick=outcome.tick;const token=engineLink.token;engineLink=null;
   broker.completePlan(token,()=>{if(outcome.reason){respond(outcome.reason);if(outcome.target)noteKnownToCaller(s,outcome.target,'outcome:'+outcome.serial+':'+outcome.tick);}return true;});
  }
  const ev=s.speech?{t:s.speech.tick,text:s.speech.text}:s.events?.find(e=>e.kind==='speech'||e.kind==='speak'||e.kind==='communicate');
  if(ev){const k=ev.t+'|'+ev.text;if(k!==autonomousSeen){autonomousSeen=k;if(callAnswered(s))respond(ev.text,true);}}
 }
 autonomousSeen=(s.events??[]).filter(e=>['speech','speak','communicate'].includes(e.kind)).map(e=>e.t+'|'+e.text)[0]??null;

 // ---- the clock ----
 let previous=null,accumulator=0,lastBeat=0;const cycles=[];let missed=0;
 function tick(now=clock()){
  if(previous===null)previous=now;
  if(!paused){
   accumulator=Math.min(84,accumulator+Math.min(84,now-previous));
   while(accumulator>=TICK_MS){
    const t=performance.now();tickBrain(s,weights);stepLife(s,1,sensorOptions);
    const elapsed=performance.now()-t;cycles.push(elapsed);if(cycles.length>180)cycles.shift();if(elapsed>TICK_MS)missed++;accumulator-=TICK_MS;
    fresh=false;
   }
   const fragment=sub.tick(s);if(fragment){onFragment(fragment,now);emit('beat',{text:fragment.text});}
  }else accumulator=0;
  previous=now;
  if(now-lastBeat>=250){lastBeat=now;afterTicks();}
 }

 // ---- commands from any viewer ----
 const H=(x,a,b)=>Math.min(b,Math.max(a,x));
 function command(op,args={}){
  switch(op){
   case 'talk':return talk(args.text,args.source==='caller-mic'?'caller-mic':'caller-text');
   case 'call':{
    const phase=s.call?.phase;
    if(phase==='ringing'||phase==='answered')interveneLife(s,'hangup');else interveneLife(s,'ring');
    syncCall();return {ok:true,phase:s.call?.phase};
   }
   case 'signal':if(callAnswered(s))interveneLife(s,'call-signal',{motion:clampN(+args.motion||0,0,1),brightness:clampN(+args.brightness||0,0,1),video:true});return {ok:true};
   case 'intervene':{
    if(!['hide','thirsty','restock'].includes(args.kind))return {ok:false};
    interveneLife(s,args.kind,args.kind==='restock'?{id:args.id==='apple'?'apple':'water'}:undefined);return {ok:true};
   }
   case 'move':{
    if(!['apple','water','ball'].includes(args.id))return {ok:false,message:'That object cannot be moved.'};
    const r=Number.isFinite(args.x)?interveneLife(s,'move',{id:args.id,x:H(args.x,-3.80,3.80),z:H(args.z,-2.81,2.81)}):interveneLife(s,'move',{id:args.id,dx:H(+args.dx||0,-.5,.5),dz:H(+args.dz||0,-.5,.5)});
    return r===false||r?.ok===false?{ok:false,message:r?.message??'That object cannot be placed there.'}:{ok:true};
   }
   case 'lungs':{const p=bodySystems(s);p.lungCapacity=p.lungCapacity<.9?1:.39;return {ok:true,reduced:p.lungCapacity<.9};}
   case 'pause':paused=!!args.on;return {ok:true,paused};
   case 'forget':clearCallMemory(s);chat=[];return {ok:true};
   case 'reset':return replace(newLife(),null,true);
   case 'import':{
    // Move a resident saved in a browser over to the Mac, only onto a brand-new one.
    if(!fresh)return {ok:false,message:'There is already a resident living here.'};
    let next;try{next=importLife(typeof args.state==='string'?args.state:JSON.stringify(args.state));}catch{return {ok:false,message:'That save could not be read.'};}
    return replace(next,{subconscious:args.subconscious??null,thoughts:Array.isArray(args.thoughts)?args.thoughts:[]},false);
   }
   default:return {ok:false,message:'Unknown command.'};
  }
 }
 function replace(next,mindSaved,isFresh){
  if(brokerCall){broker.endCall(brokerCall);brokerCall=null;boundCallId=null;}
  broker.reset();s=next;fresh=isFresh;chat=[];sensorOwner=null;engineLink=null;callPhase=null;
  sub=createSubconscious(mindSaved?.subconscious??null);
  thoughts=(mindSaved?.thoughts??[]).filter(t=>t&&typeof t.text==='string').slice(-20);
  lastActionKey=null;lastCallPhase=null;lastThoughtAt=0;
  autonomousSeen=(s.events??[]).filter(e=>['speech','speak','communicate'].includes(e.kind)).map(e=>e.t+'|'+e.text)[0]??null;
  emit('replaced',{});
  return {ok:true};
 }

 // ---- what viewers get ----
 const round=(k,v)=>typeof v==='number'?Math.round(v*1e4)/1e4:k==='grip'?undefined:v;
 // Everything needed to draw him and the room, sent ~15 times a second.
 function frame({patches=false}={}){
  return JSON.stringify({step:s.step,body:s.body,objects:s.objects,room:s.room,call:s.call,
   patches:patches&&touch?touch.lastPatches(s).map(p=>({point:p.point,activeArm:p.activeArm,surface:p.surface})):undefined},round);
 }
 // The words and state around him, sent about once a second.
 function summary(){
  const lm=s.learnedResident;
  return {identity:s.identity,action:s.action,custody:{holding:s.custody?.holding??null},apartment:apartment(s),speech:s.speech??null,
   events:(s.events??[]).slice(0,8),paused,fresh,activity:activityPhrase(s),
   brain:lm?.last?{kind:lm.last.kind,accepted:lm.last.accepted}:null,
   mind:{state:mind?.status?.state??'off',detail:mind?.status?.detail??'No model link.',thoughts:thoughts.slice(-10),train:sub.recent(5)},
   chat:chat.slice(-12)};
 }
 // The full picture for the inspector, on request.
 function detail(){
  const sorted=cycles.slice().sort((a,b)=>a-b),p95=sorted.length?sorted[Math.floor((sorted.length-1)*.95)]:null;
  const ps=touch?touch.lastPatches(s):[];
  return {state:JSON.parse(exportLife(s)).state,call:s.call,speech:s.speech??null,stream:stream?.read()??null,
   touch:touch?{regions:[...new Set(ps.map(p=>p.region))],count:ps.length,fields:touch.fieldCount}:null,
   cycles:{p95,missed},trace:sub.trace().slice(-30),physiology:bodySystems(s)};
 }
 function save(){return {life:exportLife(s),mind:{subconscious:sub.state(),thoughts,chat}};}
 return {
  get s(){return s;},get paused(){return paused;},get fresh(){return fresh;},
  tick,command,frame,summary,detail,save,activity:()=>activityPhrase(s),
  on(f){listeners.add(f);return()=>listeners.delete(f);},
 };
}
