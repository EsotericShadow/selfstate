import {estimateTouch} from './room-senses.mjs';
import {defensiveReach, internalSignals, limbSignals, validateReachMemory} from './body-nerves.mjs';
import {residentHandFrames} from './resident-hand-input.mjs';
import {stepTablePhysics,tableBlocks} from './table-physics.mjs';
import {apartment,updateApartment,drank,relieved,finishedActivity} from './apartment-state.mjs';
import {newRollHypothesis,observeOwnRoll,rollLesson} from './self-evidence.mjs';
import {ANATOMY,clearArmToWrist,chooseGrasp,defaultGrip,eyePose,gazeTarget,sceneGeometry,solveReach,visibleFromEyes} from './body-geometry.mjs';
/**
 * Resident world v3. Space is measured in metres; the engine ticks at a fixed 60 Hz.
 * Beliefs, plans and tool effects are simulation data, not hidden LLM state.
 */
export const LIFE_VERSION=3;
export const WORLD={x:4.6,z:3.4};
const TICK=60, WALK=.034, RADIUS=.255, BODY_TURN=.062,HEAD_TURN=.082;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const d=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const pos=o=>({x:o.x,z:o.z});
const armReaches=new WeakMap();
const reflexes=new WeakMap();
const needs=['hunger','thirst','fatigue','energy'];
const isConsumable=o=>o?.kind==='apple'||o?.kind==='water';
const carryable=o=>isConsumable(o);
const handling=new Set(['pickup','carry','drop','restore','eat','drink']);
const carryingTargets=new Set(['table','chair','bed','cabinet','computer']);
const movable=o=>isConsumable(o)||o?.kind==='ball';
const surfaceDist=(p,o)=>Math.hypot(Math.max(0,Math.abs(p.x-o.x)-o.w/2),Math.max(0,Math.abs(p.z-o.z)-o.l/2));
const sample=({body:b})=>({hunger:b.hunger,thirst:b.thirst,fatigue:b.fatigue,energy:b.energy});
const object=(id,x,z,w,l,h,extra={})=>({id,kind:id,label:id[0].toUpperCase()+id.slice(1),x,z,w,l,h,y:0,solid:true,visible:true,available:true,held:false,contained:null,instance:1,revision:0,...extra});
function furniture(){
 return [
  object('table',.85,-1.50,1.50,.86,.77),
  object('chair',-1.30,-.85,.55,.58,.91),
  object('bed',-2.91,-1.66,1.38,2.01,.57),
  object('lamp',2.97,1.42,.54,.54,1.74),
  object('cabinet',2.82,-2.16,.90,.62,1.55,{open:false,contents:[]}),
  object('mirror',-2.81,2.49,.72,.30,1.71),
  object('apple',.75,-1.32,.088,.088,.091,{y:.80,solid:false,label:'Apple',surface:'table'}),
  object('water',1.26,-1.39,.082,.082,.141,{y:.79,solid:false,label:'Glass of water',surface:'table',servings:3}),
  object('book',.32,-1.68,.30,.23,.043,{y:.776,solid:false,surface:'table',open:false,label:'Field notebook'}),
  object('ball',2.0,.03,.23,.23,.23,{solid:false,label:'Ball',velocity:null}),
  object('bathroom',3.58,2.50,.78,.95,1.30,{label:'Washroom'}),
  object('computer',1.34,-1.72,.49,.26,.35,{y:.79,solid:false,label:'Desk computer',surface:'table'}),
 ];
}
const knowledge=()=>({affordances:{},known:{},notes:{},revisions:0,beliefs:{},lastBrowse:0});
// Short-lived scene predictions use only ray hits, never observer events or hidden transforms.
const newAwareness=(history=[])=>({mode:'quiet',sample:{},focus:null,history,settleUntil:0,cooldownUntil:0,ownUntil:{}});
const cognition=()=>({
 self:{observations:0,actuationGain:1,bodyHeight:ANATOMY.height,bodyWidth:ANATOMY.shoulderWidth,gaze:null,lastGrasp:null,agency:[],visibleHands:null,reflectedPose:null,memoryOfSelf:null,needError:{}},
 world:knowledge(),prediction:null,outcome:null,error:null,inference:null,
 reflection:{depth:2,candidates:[],selected:null},awareness:newAwareness(),
 workspace:{axes:['hunger','thirst','fatigue','energy','visual load','belief confidence','last prediction error'],vector:[0,0,0,0,0,0,0],selected:null,tick:0},
});
const screenOf=o=>({x:o.x,y:o.y+.28,z:o.z+.066});
const emptyCall=()=>({suggestion:null,id:null,phase:'idle',screen:null,visual:null,screenVisible:false,arrived:false,ringAt:null,answeredAt:null,endedAt:null,signal:null,inbox:[]});
function identity(id){
 const createdAt=typeof id?.createdAt==='string'?id.createdAt:new Date().toISOString();
 return {id:String(id?.id??globalThis.crypto?.randomUUID?.()??('room-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2))).slice(0,96),name:String(id?.name??'Resident').slice(0,40),createdAt};
}
export function newLife(ownIdentity){
 const s={version:LIFE_VERSION,identity:identity(ownIdentity),step:0,time:0,body:{x:-.25,y:0,z:1.62,yaw:-1.4,headYaw:0,headPitch:-.19,pose:'idle',stance:'stand',handPose:null,grip:defaultGrip(),held:null,energy:.86,hunger:.36,thirst:.50,fatigue:.19,breath:.21,breathPhase:0},
 objects:furniture(),room:{lamp:true},goal:null,action:{kind:'idle',why:'Taking in the room',target:null,phase:'observing'},
 cognition:cognition(),events:[],observations:[],search:null,nav:null,thinkAt:0,speech:null,nextAction:1,actionEpoch:0,plan:null,actionRequests:[],custody:{holding:null,history:[],next:1},nextCall:1,call:emptyCall()};
 event(s,'arrival','Opened my eyes in the room.');
 senseLife(s);return s;
}
const get=(s,id)=>s.objects.find(o=>o.id===id);
const clearWork=s=>{
 leaveFurniture(s);s.nav=null;s.search=null;s.plan=null;
 s.action={kind:'idle',why:'Taking in the room',target:null,phase:'observing'};
 s.body.pose=s.custody?.holding?'carry':'idle';s.body.stance='stand';
 if(!s.custody?.holding)s.body.handPose=null;
};
function ownership(s){
 return s.custody.holding;
}
function syncCustody(s){
 const h=ownership(s);
 s.body.held=h?.object??null;
 for(const o of s.objects)o.held=!!h&&h.object===o.id&&h.instance===o.instance;
}
function custodyLog(s,type,a,held){
 const log={id:s.custody.next++,at:s.step,type,object:held.object,instance:held.instance,action:a.serial,epoch:a.epoch};
 s.custody.history.unshift(log);if(s.custody.history.length>32)s.custody.history.length=32;
 return log;
}
function currentPlan(s,a=s.action){
 const p=s.plan;
 return !!p&&a?.serial===p.serial&&a.epoch===s.actionEpoch&&a.epoch===p.epoch&&p.target===a.target&&p.kind===a.kind&&
  a.destination===p.destination&&a.on===p.on&&(!p.callId||(s.call.phase==='answered'&&s.call.id===p.callId))&&
  (!p.ringId||(s.call.id===p.ringId&&(s.call.phase==='ringing'||s.call.phase==='answered')));
}
function currentObject(s,a=s.action){
 if(!currentPlan(s,a))return null;
 const o=get(s,s.plan.target);
 return o?.instance===s.plan.instance?o:null;
}
function owns(s,o){
 const h=ownership(s);return !!h&&h.owner==='resident'&&h.object===o?.id&&h.instance===o.instance;
}
function cancelPlan(s,reason='cancelled'){
 const a=s.action;
 if(currentPlan(s,a))event(s,'cancelled','Plan stopped before any further effects.',a.target,{serial:a.serial,epoch:a.epoch,reason});
 s.actionEpoch++;s.goal=null;clearWork(s);
}
function acquire(s,a,o,grip){
 if(!currentObject(s,a)||!o.available||ownership(s)||o.held||!grip?.ok)return false;
 if(a.witness&&(a.witness.revision!==o.revision||a.witness.instance!==o.instance))return false;
 const source={x:o.x,y:o.y??0,z:o.z,contained:o.contained??null,surface:o.surface??null};
 const h={object:o.id,instance:o.instance,owner:'resident',manual:a.kind==='pickup',source,acquiredAction:a.serial,epoch:a.epoch};
 s.custody.holding=h;
 custodyLog(s,'acquire',a,h);o.contained=null;o.surface=null;syncCustody(s);refreshVisibility(s);
 return true;
}
function releaseTo(s,a,o,p,type='drop'){
 if(!currentObject(s,a)||!owns(s,o)||!p)return false;
 const h=ownership(s);
 Object.assign(o,{x:p.x,y:p.y??0,z:p.z,contained:p.contained??null,surface:p.surface??null,revision:o.revision+1});
 s.custody.holding=null;custodyLog(s,type,a,h);syncCustody(s);s.body.handPose=null;refreshVisibility(s);setBelief(s,o);
 return true;
}
function consume(s,a,o,type){
 if(!currentObject(s,a)||!owns(s,o)||!o.available)return null;
 if(type==='drink'&&(!Number.isInteger(o.servings)||o.servings<1))return null;
 const h=ownership(s),key=type==='eat'?'hunger':'thirst',before=s.body[key];
 if(type==='eat')o.available=false;
 else if(--o.servings===0)o.available=false;
 s.body[key]=clamp(before-(type==='eat'?.60:.62));custodyLog(s,type,a,h);
 if(!o.available){s.custody.holding=null;o.revision++;syncCustody(s);s.body.handPose=null;refreshVisibility(s);setMissing(s,o.id);}
 return {[key]:s.body[key]-before};
}
function leaveFurniture(s){const spot=s.action?.approachPos;if(spot){Object.assign(s.body,{x:spot.x,z:spot.z,y:0});}}
function event(s,kind,text,object,detail){
 s.events.unshift({t:s.time,kind,text,object:object??null,detail:detail??null});
 if(s.events.length>45)s.events.length=45;
}
function refreshVisibility(s){
 for(const o of s.objects){
  const box=o.contained?get(s,o.contained):null;
  o.visible=o.available&&!o.held&&(!box||box.open);
 }
 const cabinet=get(s,'cabinet');cabinet.contents=s.objects.filter(o=>o.available&&o.contained===cabinet.id).map(o=>o.id);
}
function colliders(s){return s.objects.filter(o=>o.solid);}
function within(p,o,pad=0){return o.id==='table'&&o.yaw?tableBlocks(o,p.x,p.z,pad):Math.abs(p.x-o.x)<o.w/2+pad&&Math.abs(p.z-o.z)<o.l/2+pad;}
function openFloor(s,p,pad=RADIUS){return Math.abs(p.x)<WORLD.x-pad&&Math.abs(p.z)<WORLD.z-pad&&!colliders(s).some(o=>within(p,o,pad));}
function affordance(o){
 return ({apple:['eat'],water:['drink'],chair:['sit'],bed:['sleep'],table:['inspect'],lamp:['switch'],cabinet:['open','close'],mirror:['mirror'],book:['read','sketch'],bathroom:['washroom'],ball:['roll'],computer:['answer']})[o.kind]??[];
}
function setBelief(s,o,tick=s.step){
 const old=s.cognition.world.beliefs[o.id];
 s.cognition.world.known[o.id]={id:o.id,kind:o.kind,label:o.label,affordances:affordance(o)};
 s.cognition.world.beliefs[o.id]={id:o.id,kind:o.kind,x:o.x,z:o.z,y:o.y,at:tick,observed:true,status:'observed',confidence:1,available:o.available,contained:o.contained,surface:o.surface,open:o.open,instance:o.instance,revision:o.revision};
 if(old?.available&&d(old,o)>.37&&isConsumable(o)){
  s.cognition.world.revisions++;
  s.cognition.inference={cause:'world-displacement',object:o.id,tick,old:pos(old),observed:pos(o)};
  event(s,'revision',`${o.label} is not where I remembered it.`,o.id);
 }
}
function resolveFocus(s,result,seen=null){
 const a=s.cognition.awareness,f=a.focus;if(!f)return;
 const learned={...f,result,resolvedAt:s.step,confirmed:seen?{x:seen.x,y:seen.y,z:seen.z,at:seen.at,eyes:seen.eyes}:null};
 a.history.unshift(learned);a.history.length=Math.min(12,a.history.length);
 a.focus=null;a.mode='quiet';a.settleUntil=result==='interrupted'?0:s.step+26;a.cooldownUntil=s.step+240;
 const label=s.cognition.world.known[f.object]?.label?.toLowerCase()??f.object;
 event(s,'attention',result==='confirmed'?`Checked again: the ${label} is somewhere new.`:result==='unresolved'?`I lost sight of the ${label}. I cannot tell where it went.`:`Stopped checking the ${label} for a higher priority.`,f.object,{result,prediction:f.prediction,observation:f.observation});
}
function observeChange(s,hits){
 const a=s.cognition.awareness, old=a.sample,next={};
 for(const id of s.observations){
  const o=get(s,id);if(!movable(o))continue;
  const rays=hits.filter(h=>h.object===id);
  const hit=rays[0];if(!hit)continue;
  const evidence={id,x:o.x,y:hit.target.y,z:o.z,at:s.step,eyes:rays.map(h=>h.side)};
  const prev=old[id],error=prev?d(prev,evidence):0;
  next[id]=evidence;
  const roll=s.action.kind==='roll'&&s.action.target===id?s.action.rollHypothesis:null;
  const probe=observeOwnRoll(roll,evidence);
  if(probe)roll.lastWitness={x:evidence.x,z:evidence.z,at:evidence.at};
  if(probe&&roll.verdict==='contradicted'){
   // The check comes from the resident's eyes, not observer events, revisions or physics velocity.
   s.cognition.inference={cause:'own-prediction-mismatch',object:id,tick:s.step,...probe};
   event(s,'attention','The ball did not follow the path I expected from my push.',id,{error:probe.error});
  }
  // A known motor command marks a limited causal window (e.g. while our ball
  // rolls). It does not prove everything in that window was caused by us.
  const orderedBySelf=s.step<(a.ownUntil[id]??0)||(currentPlan(s)&&s.action.target===id);
  if(a.focus?.object===id&&s.step>=a.focus.startedAt+18&&d(a.focus.observation,evidence)<.18&&
   Math.abs(deltaAngle(facing(s.body,evidence),s.cognition.self.gaze.yaw))<.35){
   resolveFocus(s,'confirmed',evidence);
  }else if(!a.focus&&!orderedBySelf&&s.action.kind==='idle'&&s.call.phase!=='answered'&&s.step>=a.cooldownUntil&&
   prev&&s.step-prev.at<=18&&error>=.32){
   a.mode='orienting';
   a.focus={object:id,startedAt:s.step,deadline:s.step+72,prediction:{...prev,through:s.step,assumption:'stationary'},observation:evidence,error,cause:'unassigned'};
   event(s,'attention','Something visible is not where I expected. Checking again.',id,{error,eyes:evidence.eyes});
  }
 }
 a.sample=next;
}
function attend(s){
 const a=s.cognition.awareness,f=a.focus;
 if(f){
  if(s.step>=f.deadline)resolveFocus(s,'unresolved');
  else adjustGaze(s.body,f.observation);
 }else if(s.step<a.settleUntil){
  s.body.headYaw+=clamp(-s.body.headYaw,-HEAD_TURN,HEAD_TURN);
  s.body.headPitch+=clamp(-.19-s.body.headPitch,-HEAD_TURN,HEAD_TURN);
 }
}
function senseLife(s){
 refreshVisibility(s);
 for(const b of Object.values(s.cognition.world.beliefs)){
  b.observed=false;
  const elapsed=(s.step-b.at)/TICK;
  b.confidence=clamp(1-elapsed*.011,.22,1);
  b.status=b.available?'remembered':'absent';
 }
 s.observations=[];
 const geometry=sceneGeometry(s.objects),eyes=eyePose(s.body),hits=[];
 for(const o of s.objects){
  const seen=visibleFromEyes(s.body,o,s.objects,s.room.lamp,geometry,eyes);
  if(seen.visible){s.observations.push(o.id);hits.push(...seen.hits);setBelief(s,o);}
 }
 s.cognition.self.gaze={...eyes,tick:s.step,hits};
 observeChange(s,hits);
 const terminal=get(s,'computer');
 if(terminal&&s.call.phase==='answered'){
  const point=screenOf(terminal);s.call.screen=point;
  // The flat display only emits toward the open room on its front (+Z).
  const target={id:terminal.id,x:point.x,z:point.z,y:point.y-.035,h:.07,available:true,visible:true};
  const v=s.body.z>point.z?visibleFromEyes(s.body,target,s.objects,s.room.lamp,geometry,eyes):{visible:false,left:false,right:false,hits:[]};
  s.call.visual={left:!!v.left,right:!!v.right,visible:!!v.visible,hits:v.hits,tick:s.step};
  s.call.screenVisible=!!v.visible;
  if(!s.call.screenVisible)s.call.signal=null;
 }
}
function values(kind,on){
 const vals={pickup:{custody:1},carry:{arrival:1},drop:{custody:0},restore:{custody:0},eat:{hunger:-.38},drink:{thirst:-.41},sit:{fatigue:-.20,energy:.11},sleep:{fatigue:-.57,energy:.40},switch:{light:on?1:0},open:{open:1},close:{open:0},mirror:{selfObservation:1},inspect:{observation:1},find:{observation:1},answer:{answered:1},read:{observation:1},roll:{travel:1.3}};
 return vals[kind]??{};
}
function memoryKey(kind,id){return kind+':'+id;}
function predict(s,kind,id,on){
 const base=values(kind,on),lesson=s.cognition.world.affordances[memoryKey(kind,id)];
 const effects={...base};
 if(lesson?.samples)for(const k of [...needs,'travel'])if(Number.isFinite(lesson.effects[k]))effects[k]=lesson.effects[k];
 const before=sample(s), expected={...before};
 for(const k of needs)if(Number.isFinite(effects[k]))expected[k]=clamp(before[k]+effects[k]);
 return {kind,target:id,tick:s.step,effects,before,expected,model:lesson?.samples?'experience':'initial expectation',samples:lesson?.samples??0};
}
function record(s,kind,id,before,expected,effects,success,reason){
 const obs=sample(s),delta={};
 for(const k of needs)delta[k]=obs[k]-before[k];
 const err={};for(const k of Object.keys(expected.effects)){
  if(Number.isFinite(obs[k])&&Number.isFinite(expected.expected[k]))err[k]=obs[k]-expected.expected[k];
  else if(Number.isFinite(effects[k]))err[k]=effects[k]-expected.effects[k];
 }
 s.cognition.prediction=expected;
 s.cognition.outcome={kind,target:id,tick:s.step,serial:expected.serial??null,success,reason,before,observed:obs,effects:{...effects},delta};
 s.cognition.error={...err,total:Object.values(err).reduce((a,v)=>a+Math.abs(v),0)};
 s.cognition.self.needError={...err};s.cognition.self.observations++;
 const key=memoryKey(kind,id);
 let lesson=s.cognition.world.affordances[key];
 if(!lesson)lesson=s.cognition.world.affordances[key]={kind,id,samples:0,attempts:0,failures:0,effects:{},lastAt:0};
 lesson.attempts++;lesson.lastAt=s.step;
 if(success){lesson.samples++;
  for(const [k,v] of Object.entries(effects))if(Number.isFinite(v)){
   const old=lesson.effects[k]??v;
   lesson.effects[k]=old+(v-old)/lesson.samples;
  }
 }else lesson.failures++;
 event(s,success?'outcome':'failed',reason,id,{kind,success,expected:expected.expected,observed:obs});
}
const GRID=.24,cols=39,rows=29;
const gridPt=i=>({x:(i%cols-(cols-1)/2)*GRID,z:(Math.floor(i/cols)-(rows-1)/2)*GRID});
const frontOf=o=>({x:o.x,z:o.z+o.l*.5+.31});
const facing=(p,q)=>Math.atan2(q.z-p.z,q.x-p.x);
const deltaAngle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
function turn(body,yaw){
 const error=deltaAngle(yaw,body.yaw);body.yaw=deltaAngle(body.yaw+clamp(error,-BODY_TURN,BODY_TURN),0);
 return Math.abs(error)<=BODY_TURN;
}
function adjustGaze(body,target){
 const aimed=gazeTarget(body,target);
 body.headYaw=(body.headYaw??0)+clamp(aimed.headYaw-(body.headYaw??0),-HEAD_TURN,HEAD_TURN);
 body.headPitch=(body.headPitch??0)+clamp(aimed.headPitch-(body.headPitch??0),-HEAD_TURN,HEAD_TURN);
}
function walkPath(s,waypoint,objectId,mode){
 const obj=get(s,objectId),source=s.body;
 const geometry=mode==='grasp'?sceneGeometry(s.objects):null;
 const estimated=mode==='grasp'&&obj?{...obj,...waypoint,visible:true,available:true,held:false}:null;
 const cabFront=obj?.id==='cabinet'?frontOf(obj):null;
 const terminalFront=obj?.id==='computer'?{x:obj.x,z:obj.z+1.03}:null;
 const isTarget=p=>{
  if(estimated&&d(p,waypoint)<.79)return chooseGrasp({...source,...p,y:0,yaw:facing(p,waypoint),pose:'idle',stance:'stand'},estimated,s.objects,geometry).ok;
  if(estimated)return false;
  if(cabFront)return d(p,cabFront)<.36&&p.z>obj.z+obj.l*.5+.19;
  if(terminalFront)return d(p,terminalFront)<.34&&p.z>obj.z+.73;
  return obj?.solid?surfaceDist(p,obj)<.49:d(p,waypoint)<.80;
 };
 if(isTarget(source))return [];
 let sourceIndex=-1,sd=MAX,field=new Uint8Array(cols*rows);
 for(let i=0;i<field.length;i++){
  const p=gridPt(i);if(!openFloor(s,p))continue;
  const dd=d(p,source);field[i]=1;if(dd<sd){sd=dd;sourceIndex=i;}
 }
 if(sourceIndex<0)return null;
 const parent=new Int16Array(field.length);parent.fill(-1);parent[sourceIndex]=sourceIndex;
 const queue=new Int16Array(field.length);let head=0,tail=1;queue[0]=sourceIndex;
 let found=-1,finalPosition=null;
 while(head<tail){
  const at=queue[head++],p=gridPt(at);
  if(isTarget(p)){found=at;break;}
  if(mode==='grasp'&&d(p,waypoint)<.97){
   const m=d(p,waypoint),ux=(waypoint.x-p.x)/m,uz=(waypoint.z-p.z)/m;
   if(m>.10)for(const step of [.05,.07,.08,.09,.10,.12,.14,.17,.19]){
    const last={x:p.x+ux*step,z:p.z+uz*step},mid={x:p.x+ux*step*.5,z:p.z+uz*step*.5};
    if(!openFloor(s,last)||!openFloor(s,mid))break;
    if(isTarget(last)){found=at;finalPosition=last;break;}
   }
   if(found>=0)break;
  }
  const x=at%cols,z=Math.floor(at/cols);
  for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]]){
   if(x+dx<0||x+dx>=cols||z+dz<0||z+dz>=rows)continue;
   const to=at+dx+dz*cols;
   if(!field[to]||parent[to]>=0||(dx&&dz&&(!field[at+dx]||!field[at+dz*cols])))continue;
   parent[to]=at;queue[tail++]=to;
  }
 }
 if(found<0)return null;
 const reverse=finalPosition?[finalPosition]:[];
 for(let i=found;i!==sourceIndex;i=parent[i])reverse.push(gridPt(i));
 if(sd>.16)reverse.push(gridPt(sourceIndex));
 return reverse.reverse();
}
const MAX=Number.POSITIVE_INFINITY;
function remembered(s,id){const b=s.cognition.world.beliefs[id];return b?.available?b:null;}
function chooseTarget(id){return ({eat:'apple',drink:'water',sit:'chair',sleep:'bed',switch:'lamp',open:'cabinet',close:'cabinet',mirror:'mirror',inspect:'table',find:'apple',read:'book',roll:'ball'})[id]??null;}
const explorePoints=[{x:-.5,z:-1.98},{x:1.1,z:2.24},{x:3.84,z:-1.3},{x:-3.95,z:.82}];
function planned(s,kind,id,on){
 const prior=predict(s,kind,id,on);
 const b=remembered(s,id);
 const score=(st,effects)=>{
  const result={...st};for(const k of needs){if(Number.isFinite(effects[k]))result[k]=clamp(st[k]+effects[k]);}
  const w=4.9*st.thirst**2*(st.thirst-result.thirst)+4.1*st.hunger**2*(st.hunger-result.hunger)+2.7*st.fatigue**2*(st.fatigue-result.fatigue)+1.7*(1-st.energy)**2*(result.energy-st.energy);
  return {result,w};
 };
 const first=score(prior.before,prior.effects);
 // Roll the resulting body model once more with the next available need action.
 const nextKinds=['drink','eat','sleep'].filter(k=>k!==kind&&remembered(s,chooseTarget(k)));
 const next=nextKinds.map(k=>({kind:k,...score(first.result,predict(s,k,chooseTarget(k)).effects)})).sort((a,b)=>b.w-a.w)[0]??null;
 const distance=b?d(s.body,b):3.6;
 return {kind,target:id,on,score:first.w+(next?.w??0)*.22-distance*.018,expected:first.result,next:next?{kind:next.kind,expected:next.result}:null,basedOn:prior.model};
}
// A ringing computer is answered whichever policy chooses his ordinary actions.
// The trained controller has no 'answer' action, and decide() (the older planner) does not run
// while it is in charge, so this reflex sits outside both. He finishes a hands-on interaction
// (eating, washing, lying down) first; walking, looking or idling gives way to the ring.
const ringWaits=new Set(['interact','grasp','withdraw']);
function respondToRing(s){
 if(s.call.phase!=='ringing'||s.action.kind==='answer')return false;
 const terminal=get(s,'computer');
 if(!terminal||d(s.body,terminal)>=5.7)return false;
 if(s.action.kind!=='idle'&&ringWaits.has(s.action.phase))return false;
 if(s.body.pose==='sleep')return false;
 start(s,{kind:'answer',target:'computer',ringId:s.call.id});
 s.action.why='Heard the computer ringing';
 return true;
}
function workspace(s,list,chosen){
 const b=s.body,belief=Object.values(s.cognition.world.beliefs);
 s.cognition.reflection={depth:2,candidates:list,selected:chosen?.kind??'idle'};
 s.cognition.workspace={axes:['hunger','thirst','fatigue','energy','visual load','belief confidence','last prediction error'],vector:[
  b.hunger,b.thirst,b.fatigue,b.energy,clamp(s.observations.length/12),belief.length?belief.reduce((a,x)=>a+x.confidence,0)/belief.length:0,clamp(s.cognition.error?.total??0),
 ],selected:chosen?.kind??'idle',tick:s.step};
}
function start(s,choice,fromUser=false){
 if(s.cognition.awareness.focus)resolveFocus(s,'interrupted');
 if(currentPlan(s))cancelPlan(s,'superseded');else leaveFurniture(s);
 s.body.pose=ownership(s)?'carry':'idle';s.body.stance='stand';
 if(!ownership(s))s.body.handPose=null;
 const {kind,target,on,destination,requestId,callId,ringId}=choice;
 const serial=s.nextAction++, epoch=++s.actionEpoch, instance=get(s,target)?.instance;
 s.plan=Object.freeze({kind,target,on,destination,serial,epoch,instance,requestId:requestId??null,callId:callId??null,ringId:ringId??null});
 s.cognition.prediction={...predict(s,kind,target,on),serial};
 s.action={kind,serial,epoch,destination,why:fromUser?`Following the request to ${kind}`:`Chose ${kind} after predicting what would change`,target,phase:((kind==='eat'||kind==='drink'||kind==='drop')&&ownership(s)?.object===target)?'interact':'planning',on,fromUser,spent:0,witness:null};
 s.nav=null;s.search=null;
 event(s,'intention',fromUser?`Planning to ${kind}.`:`I’ll ${kind} next.`,target);
 if(!fromUser&&(kind==='eat'||kind==='drink'||kind==='sleep')&&s.step>(s.speech?.tick??-10000)+1800){
  s.speech={tick:s.step,text:({eat:'I think I should eat something.',drink:'I could use a drink.',sleep:'I should lie down for a bit.'})[kind]}; 
 }
}
// Visitors can offer a goal. The resident arbitrates against its own state.
function pressNeed(s){
 const b=s.body;
 return b.thirst>=.72?{key:'thirst',kind:'drink',target:'water',line:'I need a drink first.'}:
  b.hunger>=.78?{key:'hunger',kind:'eat',target:'apple',line:'I need something to eat first.'}:
  b.fatigue>=.78||b.energy<=.24?{key:'fatigue',kind:'sleep',target:'bed',line:'I need to rest first.'}:null;
}
function reconsiderSuggestion(s){
 const offered=s.call.suggestion;
 if(!offered||s.call.phase!=='answered'||s.action.kind!=='idle')return false;
 if(s.step>=offered.until){s.call.suggestion=null;return false;}
 if(pressNeed(s)||s.step<offered.notBefore)return false;
 s.call.suggestion=null;
 const known=remembered(s,offered.target), target=get(s,offered.target);
 if(!known||target?.instance!==offered.instance)return false;
 const choice=planned(s,offered.kind,offered.target,offered.on);
 // Optional turns should remain believable; he can leave a long trip for later.
 if(d(s.body,known)>3.2||s.body.energy<.40)return false;
 const r=requestLifePlan(s,{...offered,source:'call',callId:s.call.id});
 if(!r.ok)return false;
 s.action.why='Chose to revisit the suggestion after taking care of myself';
 event(s,'choice','I’m ready to come back to that now.',choice.target);
 s.speech={tick:s.step,text:r.text};
 return true;
}
function decide(s){
 if(reconsiderSuggestion(s))return;
 if(s.step<s.thinkAt){workspace(s,[],null);return;}
 const b=s.body, c=s.cognition.world;
 const candidates=[],hasHold=!!ownership(s);
 const want=(kind,id,need)=>{
  const prior=c.affordances[memoryKey(kind,id)];
  if(!hasHold&&need&&remembered(s,id)&&(!prior||!prior.failures||prior.lastAt+720<s.step))candidates.push(planned(s,kind,id));
 };
 want('drink','water',b.thirst>.50);want('eat','apple',b.hunger>.51);
 want('sleep','bed',b.fatigue>.57||b.energy<.33);
 want('sit','chair',b.fatigue>.37&&b.energy>.33);
 const terminal=get(s,'computer');
 if(s.call.phase==='ringing'&&terminal&&d(b,terminal)<5.7){
  candidates.push({kind:'answer',target:'computer',ringId:s.call.id,score:.65,basedOn:'heard ring'});
 }
 if(!hasHold&&!candidates.length&&b.hunger>.70&&!remembered(s,'apple')&&s.step>c.lastBrowse+2400){
  c.lastBrowse=s.step;
  candidates.push({kind:'find',target:'apple',score:.31,basedOn:'unmet hunger'});
 }
 if(!hasHold&&!candidates.length&&s.step>s.thinkAt&&s.step>c.lastBrowse+1300){
  const place=['mirror','table','cabinet','chair','lamp'].find(id=>!c.affordances[memoryKey(id==='mirror'?'mirror':'inspect',id)]?.attempts&&remembered(s,id));
  if(place){c.lastBrowse=s.step;
   const kind=place==='mirror'?'mirror':'inspect';candidates.push({kind,target:place,score:.1,basedOn:'unexamined object'});}
 }
 candidates.sort((x,y)=>y.score-x.score);
 const best=candidates[0];
 workspace(s,candidates,best);
 if(best&&best.score>-.01)start(s,best);
}
function impliedWaypoints(s,id){
 const b=remembered(s,id), cab=remembered(s,'cabinet');
 const list=b?[{...pos(b),source:'remembered',id}]:[];
 if(id==='apple'&&(cab||s.cognition.world.known.cabinet))list.push({...pos(cab??get(s,'cabinet')),source:'container',id:'cabinet'});
 for(const p of explorePoints)list.push({...p,source:'scan',id:null});
 return list;
}
function planPath(s,waypoint,objectId,mode='walk'){
 const targets=walkPath(s,waypoint,objectId,mode);
 s.nav={waypoint:{...pos(waypoint),y:waypoint.y},objectId,mode,targets:targets??[],i:0,failed:!targets};
 return !s.nav.failed;
}
function movement(s){
 const n=s.nav;if(!n||n.failed)return 'failed';
 const a=s.body,p=n.targets[n.i];
 if(!p){
  if(n.mode==='scan')return 'arrived';
  const hit=n.objectId==='computer'?screenOf(get(s,'computer')):{...n.waypoint,y:(n.waypoint.y??.72)+.10};
  const turned=turn(a,facing(a,hit));adjustGaze(a,hit);
  return turned?'arrived':'walking';
 }
 let t=d(a,p);
 if(t<(n.mode==='grasp'?.007:.040)){n.i++;return 'walking';}
 const dir={x:(p.x-a.x)/t,z:(p.z-a.z)/t},power=a.energy>.13?1:.69;
 const stride=Math.min(t,WALK*power*(1-.16*apartment(s).stress));
 const q={x:a.x+dir.x*stride,z:a.z+dir.z*stride};
 const heading=Math.atan2(dir.z,dir.x),aligned=turn(a,heading);
 adjustGaze(a,{...n.waypoint,y:(n.waypoint.y??.82)+.10});
 if(!aligned){a.pose='turn';return 'walking';}
 a.pose='walk';
 // Walk phase advances with distance covered (both the drawn legs and the felt feet follow it).
 if(openFloor(s,q)){a.x=q.x;a.z=q.z;a.stride=((Number.isFinite(a.stride)?a.stride:0)+stride*11)%(2*Math.PI);}
 else{n.failed=true;return 'failed';}
 return 'walking';
}
function setMissing(s,id){
 const b=s.cognition.world.beliefs[id];if(b){b.available=false;b.observed=false;b.status='absent';b.at=s.step;}
}
function resourceSearch(s,a){
 const id=a.target,o=get(s,id);
 if(!s.search)s.search={id,points:impliedWaypoints(s,id),i:0,since:s.step,scanned:0,exhausted:false};
 const plan=s.search;
 // A new visual observation is evidence. Observer changes alone never retarget this plan.
 const active=s.cognition.world.beliefs[id];
 if(o&&active?.observed&&active.available&&a.kind==='find')return finish(s,true,`Found the ${o.label.toLowerCase()} by sight.`,{observation:1});
 if(o&&a.kind!=='find'&&active?.available&&active.instance===o.instance&&(active.observed||s.nav?.mode==='grasp')){
  if(s.nav?.mode!=='grasp'||d(s.nav.waypoint,active)>.09||a.witness?.revision!==active.revision){
   const planned=planPath(s,active,id,'grasp');a.phase='approach';
   a.witness={id,instance:active.instance,revision:active.revision};
   if(!planned){
    const test=chooseGrasp({...s.body,yaw:facing(s.body,active)},o,s.objects);
    s.cognition.self.lastGrasp={...test,object:id,tick:s.step};
    return finish(s,false,`I could see the ${o.label.toLowerCase()} but could not find a safe grip or a clear reach.`,{grasp:0});
   }
  }
  const outcome=movement(s);
  if(outcome==='arrived'){
   if(o.visible&&d(o,active)<.10&&a.witness?.revision===o.revision){a.phase='interact';s.nav=null;return;}
   s.nav=null;
  }else if(outcome!=='failed')return;
 }
 a.phase='looking';
 const p=plan.points[plan.i];
 if(!p||s.step-plan.since>1900){
  plan.exhausted=true;return finish(s,false,`I couldn’t locate the ${o?.label.toLowerCase()??id} after checking ${plan.i} places.`,{observation:0});
 }
 if(!s.nav||s.nav.objectId!==p.id||d(s.nav.waypoint,p)>.1)planPath(s,p,p.id,p.source==='scan'?'scan':'walk');
 const m=movement(s);
 if(m==='walking')return;
 if(m==='arrived'&&p.source==='container'){
  const cab=get(s,p.id);
  if(cab&&!cab.open){cab.open=true;refreshVisibility(s);setBelief(s,cab);event(s,'action','Opened the cabinet to look inside.',cab.id);}
  if(cab){Object.assign(s.body,gazeTarget(s.body,{x:cab.x,y:.9,z:cab.z}));senseLife(s);}
  if(s.observations.includes(id))return;
 }
 if(m==='arrived'&&p.source==='remembered'&&(!o?.visible||d(o,p)>.33)&&active?.available){
  setMissing(s,id);s.cognition.world.revisions++;
  s.cognition.inference={cause:'stale-location',object:id,tick:s.step,old:pos(p)};
  event(s,'revision',`The ${o?.label.toLowerCase()??id} isn’t at its last known spot.`,id);
 }
 if(m==='arrived'&&p.source==='scan'&&plan.scanned<110){turn(s.body,s.body.yaw+.06);s.body.headYaw=0;s.body.headPitch=-.34;plan.scanned++;return;}
 plan.i++;plan.scanned=0;s.nav=null;
}
function finish(s,success,reason,effects={}){
 const a=s.action;if(!currentPlan(s,a))return;
 const p=a.prediction??{...predict(s,a.kind,a.target,a.on),serial:a.serial};
 record(s,a.kind,a.target,a.before??p.before,p,effects,success,reason);
 s.goal=null;s.thinkAt=s.step+150;clearWork(s);
}
function orient(a,o){turn(a,facing(a,o));adjustGaze(a,{x:o.x,z:o.z,y:(o.y??0)+o.h*.57});}
function changeNeed(s,effects){
 for(const [k,v] of Object.entries(effects))if(needs.includes(k))s.body[k]=clamp(s.body[k]+v);
 return Object.fromEntries(Object.keys(effects).map(k=>[k,effects[k]]));
}
const freeOfLoose=(s,o,p)=>!s.objects.some(other=>other!==o&&other.available&&!other.held&&!other.solid&&
 Math.abs((other.y??0)-(p.y??0))<Math.max(.09,other.h*.82)&&d(other,p)<(Math.max(o.w,o.l)+Math.max(other.w,other.l))*.49);
function restorablePlace(s,o){
 const h=ownership(s),p=h?.source;
 if(!p||!freeOfLoose(s,o,p))return null;
 const support=p.surface?get(s,p.surface):null,box=p.contained?get(s,p.contained):null;
 if(p.surface&&(!support||!within(p,support)||Math.abs(p.y-support.h)>.10))return null;
 if(p.contained&&(!box?.open||!within(p,box)))return null;
 if(!support&&!box&&!openFloor(s,p,Math.max(o.w,o.l)/2))return null;
 return p;
}
function sourcePlacement(s,o){
 const p=restorablePlace(s,o);if(!p)return null;
 const g=chooseGrasp({...s.body,pose:'idle',stance:'stand',yaw:facing(s.body,p)}, {...o,...p,held:false,visible:true},s.objects);
 return g.ok?p:null;
}
function floorPlacement(s,o){
 const b=s.body;
 const angles=[0,Math.PI/3,-Math.PI/3,Math.PI*.72,-Math.PI*.72,Math.PI];
 const radius=Math.max(o.w,o.l)/2+.02;
 for(const theta of angles)for(const r of [.38,.47,.57]){
  const heading=b.yaw+theta;
  const p={x:b.x+Math.cos(heading)*r,y:0,z:b.z+Math.sin(heading)*r,surface:null,contained:null};
  if(!openFloor(s,p,radius)||!freeOfLoose(s,o,p))continue;
  const g=chooseGrasp({...b,pose:'idle',stance:'stand',yaw:heading},{...o,...p,held:false,visible:true},s.objects);
  if(g.ok)return p;
 }
 return null;
}
function holdHand(s,o,phase='carry',interpolation=1,initial=null){
 const b=s.body,grip=initial??b.handPose??s.cognition.self.lastGrasp,r=grip?.side==='left'?-1:1;
 const yaw=b.yaw, f={x:Math.cos(yaw),z:Math.sin(yaw)},side={x:-f.z*r,z:f.x*r};
 const m=phase==='lift'?{x:b.x+f.x*.18,y:b.y+1.49,z:b.z+f.z*.18}:
  {x:b.x+f.x*.36+side.x*.13,y:b.y+1.09,z:b.z+f.z*.36+side.z*.13};
 const origin=initial?.target??m,t=interpolation;
 const h={x:origin.x+(m.x-origin.x)*t,y:origin.y+(m.y-origin.y)*t,z:origin.z+(m.z-origin.z)*t};
 const stance=initial&&t<.38?initial.posture:'stand';
 const carry=solveReach(b,h,{side:r<0?'left':'right',posture:stance,elbow:'over'});
 if(carry.ok){
  const prior=grip?.target??h;
  b.stance=stance;
  b.handPose={...carry,object:o.id,phase,contacts:(grip?.contacts??[]).map(c=>({
   digit:c.digit,point:{x:c.point.x+h.x-prior.x,y:c.point.y+h.y-prior.y,z:c.point.z+h.z-prior.z},
  }))};
 }
}
function interact(s,a){
 const o=currentObject(s,a),b=s.body;if(!o)return finish(s,false,'That exact object is no longer available.');
 if(!a.prediction){a.prediction={...predict(s,a.kind,a.target,a.on),serial:a.serial};s.cognition.prediction=a.prediction;}
 if(!a.before)a.before=sample(s);
 a.spent++;
 const at=o?(o.solid?surfaceDist(b,o):d(b,o)):MAX;if(!o||(!o.held&&a.release===undefined&&at>(o.solid?.67:1.42)))return finish(s,false,'I did not get close enough to use it.');
 if(a.kind==='answer'){
  if(s.call.phase!=='ringing')return finish(s,false,'The ringing stopped before I answered.');
  b.pose='inspect';const screen=screenOf(o);
  const turned=turn(b,facing(b,screen));adjustGaze(b,screen);
  if(!turned||a.spent<22)return;
  const target={id:o.id,x:screen.x,z:screen.z,y:screen.y-.035,h:.07,visible:true,available:true};
  const sees=b.z>screen.z?visibleFromEyes(b,target,s.objects,s.room.lamp):null;
  if(!sees?.visible){
   if(a.spent<75)return;
   return finish(s,false,'The computer rang, but I could not see the screen to answer it.');
  }
  s.call={...s.call,phase:'answered',screen,answeredAt:s.step,arrived:true};
  senseLife(s);event(s,'call','Answered the call at the computer.',o.id);
  return finish(s,true,'Answered from in front of the computer.',{answered:1});
 }
 if(!o.held)orient(b,o);
 if(a.kind==='drop'||a.kind==='restore'){
  if(!owns(s,o))return finish(s,false,'I am not holding that object.',{custody:0});
  b.pose='inspect';if(a.spent<12)return;
  const p=a.kind==='restore'?sourcePlacement(s,o):floorPlacement(s,o);
  if(!p)return finish(s,false,a.kind==='restore'?'I cannot safely reach its original place from here, so I kept holding it.':'There is no clear place in reach, so I kept holding it.',{custody:1});
  if(!releaseTo(s,a,o,p,a.kind))return finish(s,false,'The handoff was no longer valid.',{custody:1});
  return finish(s,true,a.kind==='restore'?`Put the ${o.label.toLowerCase()} back where I picked it up.`:`Put the ${o.label.toLowerCase()} down without using it.`,{custody:0});
 }
 if(a.kind==='pickup'||a.kind==='eat'||a.kind==='drink'){
  const isTake=a.kind==='pickup';
  b.pose=isTake?'reach':a.kind;
  if(!owns(s,o)){
   if(!o.available||!o.visible)return finish(s,false,`The ${o.label.toLowerCase()} is no longer within reach.`);
   const reachBefore=armReaches.get(a);
   // An already visible target may shift slightly while the arm is moving.
   // Recheck identity and current sight; a larger or unobserved change still replans.
   if(a.witness?.revision!==o.revision&&a.witness?.instance===o.instance&&reachBefore&&
      Math.hypot(o.x-reachBefore.anchor.x,(o.y??0)-reachBefore.anchor.y,o.z-reachBefore.anchor.z)<=.015&&
      visibleFromEyes(b,o,s.objects,s.room.lamp).visible){
    a.witness={id:o.id,instance:o.instance,revision:o.revision};
   }
   if(a.witness?.revision!==o.revision||a.witness?.instance!==o.instance){
    if((a.replans=(a.replans??0)+1)>3)return finish(s,false,'The object moved too many times for a safe pickup.');
    a.phase='looking';a.spent=0;a.witness=null;armReaches.delete(a);b.handPose=null;s.nav=null;return;
   }
   if(a.spent<7)return;
   const geometry=sceneGeometry(s.objects);
   const grip=chooseGrasp(b,o,s.objects,geometry);
   s.cognition.self.lastGrasp={...grip,object:o.id,tick:s.step};
   if(!grip.ok)return finish(s,false,`I could not close my fingers and thumb around the ${o.label.toLowerCase()} from here.`,{grasp:0});
   let reach=armReaches.get(a);
   if(!reach||reach.side!==grip.side||reach.posture!==grip.posture){
    const ry=grip.shoulder.y-.32,dx=grip.target.x-b.x,dz=grip.target.z-b.z;
    const start={x:b.x+dx*.30,y:ry,z:b.z+dz*.30};
    reach={side:grip.side,posture:grip.posture,since:s.step,origin:start,anchor:{x:o.x,y:o.y??0,z:o.z}};
    armReaches.set(a,reach);
   }
   const context=grip.side+':'+grip.posture;
   const reflex=reflexes.get(a);
   const prior=s.cognition.motorMemory?.[context]?.lift??0;
   const lift=reflex?.lift??prior;
   const u=clamp((s.step-reach.since)/24),ease=u*u*(3-2*u);
   const liftY=lift*Math.sin(Math.PI*u);
   if(reflex&&s.step<=reflex.at+4){b.handPose=null;return;}

   if(u<1){
    const q={x:reach.origin.x+(grip.target.x-reach.origin.x)*ease,y:reach.origin.y+(grip.target.y-reach.origin.y)*ease+liftY,z:reach.origin.z+(grip.target.z-reach.origin.z)*ease};
    const p=solveReach(b,q,{side:grip.side,posture:grip.posture,elbow:'over'});
    if(p.ok&&clearArmToWrist(p,geometry,o.id)){b.stance=p.posture;b.handPose={...p,phase:'approach',object:o.id};}
    else b.handPose=null;
    return;
   }
   armReaches.delete(a);
   if(!acquire(s,a,o,grip))return finish(s,false,'The grip changed before I could safely take it.',{grasp:0});
   b.stance=grip.posture;b.handPose={...grip,object:o.id,phase:'grasp'};
   if(reflex){
    const m=s.cognition.motorMemory??={};
    m[context]={lift:reflex.lift,count:Math.min(65535,(m[context]?.count??0)+1)};
    reflexes.delete(a);
   }
   a.grasp=grip;a.heldSince=a.spent;
   event(s,'action',`Picked up the ${o.label.toLowerCase()}.`,o.id,{hand:grip.side,posture:grip.posture});
  }else{
   if(!a.grasp){a.grasp=b.handPose?.object===o.id?b.handPose:null;a.heldSince=0;}
   const t=clamp((a.spent-(a.heldSince??0))/31);
   holdHand(s,o,isTake?'carry':'lift',t,a.grasp);
  }
  if(isTake){
   if(a.spent-(a.heldSince??0)<26)return;
   return finish(s,true,`I am holding the ${o.label.toLowerCase()}. I did not use it.`,{custody:1});
  }
  if(a.spent-(a.heldSince??0)<48)return;
  const effects=consume(s,a,o,a.kind);
  if(!effects)return finish(s,false,'I am no longer holding an item I can use.');
  if(a.kind==='drink')drank(s);
  if(a.kind==='drink'&&owns(s,o)&&!ownership(s).manual){
   const p=sourcePlacement(s,o)??floorPlacement(s,o);
   if(p)releaseTo(s,a,o,p,'set-down-after-use');
  }
  return finish(s,true,a.kind==='eat'?'Ate the apple. Hunger eased.':'Drank water. Thirst eased.',effects);
 }
 if(a.kind==='washroom'){
  b.pose='inspect';orient(b,o);
  if(a.spent===1){a.arrival=pos(b);a.initialPressure=apartment(s).bladder;}
  if(a.spent<95)return;
  const delta=relieved(s);
  return finish(s,true,'Used the washroom.',{relief:delta});
 }
 if(a.kind==='sketch'){
  b.pose='inspect';orient(b,o);
  const eyes=eyePose(b);
  if(!visibleFromEyes(b,o,s.objects,s.room.lamp,undefined,eyes).visible){
   if(a.spent<55)return;
   return finish(s,false,'Couldn’t see the page clearly enough to sketch.');
  }
  if(a.spent<105)return;
  o.open=true;const effect=finishedActivity(s,'sketch');setBelief(s,o);
  return finish(s,true,'Made a sketch in the notebook.',{engagement:effect});
 }
 if(a.kind==='sit'||a.kind==='sleep'){
  if(!a.approachPos){a.approachPos=pos(b);b.x=o.x;b.z=o.z;b.y=a.kind==='sit'?.44:.48;}
  b.pose=a.kind==='sit'?'sit':'sleep';
  const vitals=a.kind==='sit'?{fatigue:-.0017,energy:.0006}:{fatigue:-.0029,energy:.0027};
  changeNeed(s,vitals);
  if(a.spent<(a.kind==='sit'?150:255))return;
  return finish(s,true,a.kind==='sit'?'Sat down and recovered a little.':'Slept and recovered energy.',{fatigue:b.fatigue-a.before.fatigue,energy:b.energy-a.before.energy});
 }
 if(a.kind==='roll'){
  b.pose='inspect';
  if(a.release===undefined){
   if(a.spent<36)return;
   const axis=Math.atan2(o.z-b.z,o.x-b.x), viable=[axis,axis+.65,axis-.65,axis+1.20,axis-1.20];
   const best=viable.map(heading=>{
    let distance=0;
    for(let i=1;i<=14;i++){const r=i*.12,q={x:o.x+Math.cos(heading)*r,z:o.z+Math.sin(heading)*r};if(!openFloor(s,q,.13))break;distance=r;}
    return {heading,distance};
   }).sort((l,r)=>r.distance-l.distance)[0];
   if(best.distance<.30)return finish(s,false,'There is not enough clear floor to roll the ball.',{travel:0});
   a.release=pos(o);a.rollHypothesis=newRollHypothesis(a.release,best.heading,s.step,best.distance);s.cognition.awareness.ownUntil[o.id]=s.step+180;o.velocity={x:Math.cos(best.heading)*.068,z:Math.sin(best.heading)*.068,travel:0};event(s,'action','Rolled the ball across the floor.',o.id);
   return;
  }
  if(o.velocity)return;
  const lesson=rollLesson(a.rollHypothesis,s.step);
  const history=s.cognition.self.agency??=[];
  if(lesson){history.unshift(lesson);history.length=Math.min(history.length,12);}
  if(lesson?.verdict==='contradicted'){
   const known=remembered(s,'ball');
   const checked=known?.observed&&s.step-known.at<=9;
   return finish(s,false,checked?'I pushed it, but it went somewhere I didn’t predict. I can see where it is now.':'I pushed it, but it veered away. I can’t see where it stopped.',{});
  }
  if(lesson?.verdict!=='supported')return finish(s,false,'I pushed it, but I didn’t see enough to confirm how it moved.',{});
  return finish(s,true,'I saw the ball start moving the way I expected when I pushed it.',{travel:d(a.release,a.rollHypothesis.lastWitness)});
 }
 b.pose='inspect';if(a.spent<33)return;
 if(a.kind==='read'){
  o.open=true;setBelief(s,o);finishedActivity(s,'read');
  const content='The lamp switch is on the far side of the room. Turn it off and distant objects are harder to see.';
  s.cognition.world.notes??={};s.cognition.world.notes.lamp={source:o.id,text:content,at:s.step};
  event(s,'memory',content,o.id);
  return finish(s,true,'Read a note about the lamp and added it to memory.',{observation:1});
 }
 if(a.kind==='switch'){
  s.room.lamp=!!a.on;return finish(s,true,s.room.lamp?'Switched the lamp on.':'Switched the lamp off.',{light:Number(s.room.lamp)});
 }
 if(a.kind==='open'||a.kind==='close'){
  o.open=a.kind==='open';refreshVisibility(s);setBelief(s,o);senseLife(s);
  return finish(s,true,o.open?'Opened the cabinet.':'Closed the cabinet.',{open:Number(o.open)});
 }
 if(a.kind==='mirror'){
  const f=s.cognition.self;
  f.memoryOfSelf=f.reflectedPose?{...f.reflectedPose}:null;
  f.reflectedPose={at:s.step,x:b.x,z:b.z,yaw:b.yaw,pose:b.pose};
  f.visibleHands=2;
  s.cognition.inference={cause:'reflection',object:o.id,tick:s.step};
  return finish(s,true,'Looked into the mirror and updated my position and pose.',{selfObservation:1});
 }
 setBelief(s,o);
 return finish(s,true,`Examined the ${o.label.toLowerCase()}.`,{observation:1});
}
function execute(s){
 const a=s.action;
 if(a.kind==='idle'){
  const h=ownership(s);s.body.pose=h?'carry':'idle';
  if(h)holdHand(s,get(s,h.object));
  attend(s);
  return;
 }
 if(!currentPlan(s,a)){cancelPlan(s,'stale');return;}
 if(!currentObject(s,a))return finish(s,false,'That exact object was replaced before I could act.');
 if(a.kind==='carry'){
  const o=currentObject(s,a),to=get(s,s.plan.destination);
  if(!owns(s,o)||!to?.solid)return finish(s,false,'I cannot carry that object to that place.',{arrival:0});
  if(!s.nav){if(!planPath(s,to,to.id))return finish(s,false,'I could not find a clear carrying route.',{arrival:0});a.phase='approach';}
  const moved=movement(s);holdHand(s,o);
  if(moved==='failed')return finish(s,false,'The carrying route was obstructed; I kept holding it.',{arrival:0});
  if(moved==='arrived')return finish(s,true,`Carried the ${o.label.toLowerCase()} to the ${to.label.toLowerCase()}. I’m still holding it.`,{arrival:1});
  return;
 }
 if(a.phase==='interact'){interact(s,a);return;}
 if(a.kind==='restore'){
  const o=currentObject(s,a),target=restorablePlace(s,o);
  if(!owns(s,o)||!target)return finish(s,false,'The original place is blocked, so I kept holding it.',{custody:1});
  if(sourcePlacement(s,o)){a.phase='interact';s.nav=null;return;}
  if(!s.nav&&!planPath(s,target,o.id,'grasp'))return finish(s,false,'There is no safe route back to the original place.',{custody:1});
  const moved=movement(s);holdHand(s,o);
  if(moved==='failed')return finish(s,false,'The original route is blocked, so I kept holding it.',{custody:1});
  if(moved==='arrived'){a.phase='interact';s.nav=null;}
  return;
 }
 if(a.kind==='eat'||a.kind==='drink'||a.kind==='pickup'||a.kind==='find'){resourceSearch(s,a);return;}
 if(!s.nav){
  const b=remembered(s,a.target);
  // Furniture and controls are fixed. Deliberate exploration is allowed without assuming unobserved contents.
  const home=b??get(s,a.target);
  if(!home||!planPath(s,home,a.target))return finish(s,false,'I could not walk to that object.');
  a.phase='approach';
 }
 const moved=movement(s);
 if(moved==='failed')return finish(s,false,'My route to that object was obstructed.');
 if(moved==='arrived'){a.phase='interact';s.nav=null;}
}
function advance(s){
 s.step++;s.time=s.step/TICK;
 if(s.call.phase==='ringing'&&s.step-s.call.ringAt>1800)endCall(s,'missed');
 const ball=get(s,'ball');
 if(ball?.velocity){
  const q=ball.velocity,p=pos(ball),fx={x:p.x+q.x,z:p.z},fz={x:p.x,z:p.z+q.z};
  if(openFloor(s,fx,.125))ball.x=fx.x;else q.x*=-.48;
  if(openFloor(s,fz,.125))ball.z=fz.z;else q.z*=-.48;
  q.travel+=d(p,ball);q.x*=.952;q.z*=.952;
  if(Math.hypot(q.x,q.z)<.002){ball.lastTravel=q.travel;ball.velocity=null;}
 }
 if(s.step%9===1)senseLife(s);
 if(s.step%15===0){
  if(respondToRing(s));
  else if(s.action.kind==='idle'&&!s.externalPolicy)decide(s);
  else workspace(s,s.cognition.reflection.candidates,{kind:s.action.kind});
 }
 execute(s);
 updateApartment(s);
 const b=s.body,rest=b.pose==='sleep'||b.pose==='sit',walk=b.pose==='walk';
 b.hunger=clamp(b.hunger+.000032);b.thirst=clamp(b.thirst+(walk?.000067:.000047));
 if(!rest){b.fatigue=clamp(b.fatigue+(walk?.000055:.000012));b.energy=clamp(b.energy-(walk?.000041:.000008));}
 // Breath is a quasi-periodic chest phase, not a clinical oxygen simulation.
 b.breathPhase=((b.breathPhase??0)+(walk?2.08:rest?1.48:1.68)/TICK)%(2*Math.PI);b.breath=.5+.5*Math.sin(b.breathPhase);
}
export function stepLife(s,n=1,tableContact=null){
 for(let i=0;i<clamp(Number.isFinite(n)?Math.floor(n):0,0,36000);i++){
  advance(s);
  const manual=tableContact?.handsAtStep;
  // Providing a manual producer claims both hands for this tick, even if empty.
  // Never combine two owners or let a mode switch inherit a previous position.
  const hands=typeof manual==='function'?(tableContact.handsAtStep(s.step)??[]):residentHandFrames(s.body);
  const contacts=stepTablePhysics(s,hands,WORLD,s.step,typeof manual==='function'?'manual':'resident');
  if(contacts.length)tableContact?.onContacts?.(contacts);
  const signals=limbSignals(s,{skipForearm:typeof manual==='function'});
  const sensed=signals.filter(p=>!p.activeArm||tableContact?.muteForearm!==true);
  const self=internalSignals(s.body);
  const a=s.action,arm=s.body.handPose;
  if(arm?.phase==='approach'&&!reflexes.has(a)&&armReaches.has(a)){
   const estimated=sensed.filter(p=>p.activeArm).map(p=>estimateTouch(p));
   const r=defensiveReach(s.cognition.motorMemory??{},estimated,arm.side,arm.side+':'+arm.posture);
   if(r){
    reflexes.set(a,r);
    const reach=armReaches.get(a);reach.since=s.step+4;
    s.cognition.lastReachAdjustment={receptor:r.receptor,tick:r.at};
   }
  }
  tableContact?.onBodySignals?.({tick:s.step,contacts:sensed,self,motorIntent:reflexes.has(a)&&!arm?{phase:'withdraw',side:armReaches.get(a)?.side}:armReaches.has(a)?{phase:'approach',side:armReaches.get(a).side}:a.grasp?{phase:arm?.phase??'grasp',side:a.grasp.side}:null});
 }
 return s;
}
const validKinds=new Set(['pickup','carry','drop','restore','eat','drink','find','inspect','sit','sleep','mirror','switch','open','close','roll','read','sketch','washroom','stop']);
const fixedTargets={eat:'apple',drink:'water',sit:'chair',sleep:'bed',mirror:'mirror',switch:'lamp',open:'cabinet',close:'cabinet',roll:'ball',read:'book',sketch:'book',washroom:'bathroom'};
const fail=(reason,text)=>({ok:false,reason,text});
function rememberRequest(s,id,reply){
 if(!id)return reply;
 s.actionRequests.unshift({id,ok:reply.ok,serial:reply.serial??null,epoch:reply.epoch??null});
 if(s.actionRequests.length>48)s.actionRequests.length=48;
 return reply;
}
export function requestLifePlan(s,raw){
 const {kind,target,on,destination,requestId,source,callId}=raw??{};
 if(!validKinds.has(kind))return fail('unknown-action','That action is not available here.');
 if((source==='call'||callId!=null)&&(s.call.phase!=='answered'||s.call.id!==callId))return fail('stale-call','That computer call is no longer active.');
 if(requestId!=null&&(typeof requestId!=='string'||!/^[\w.:-]{1,100}$/.test(requestId)))return fail('invalid-request-id','That request was not valid.');
 const previous=requestId&&s.actionRequests.find(x=>x.id===requestId);
 if(previous)return {...fail('duplicate-request','I already received that request.'),serial:previous.serial,epoch:previous.epoch};
 if(kind==='stop'){
  if(source==='call'){
   s.call.suggestion=null;
   if(currentPlan(s)&&!s.action.fromUser)return fail('own-action','I heard you. I’m going to finish what I’m doing.');
  }
  if(s.cognition.awareness.focus)resolveFocus(s,'interrupted');
  cancelPlan(s,'stopped');s.thinkAt=s.step+600;
  return rememberRequest(s,requestId,{ok:true,text:ownership(s)?'I stopped. I’m still holding the object safely.':'I’ll stop what I’m doing.',epoch:s.actionEpoch});
 }
 const o=get(s,target);
 if(!o||fixedTargets[kind]&&fixedTargets[kind]!==target||
  (handling.has(kind)&&!carryable(o)))return fail('incompatible-target','That action does not fit that object.');
 if(kind==='switch'&&typeof on!=='boolean')return fail('missing-state','Should I turn the lamp on or off?');
 if(kind==='carry'&&(!carryingTargets.has(destination)||!get(s,destination)?.solid))return fail('bad-destination','Choose a reachable piece of furniture to carry it to.');
 if(kind!=='carry'&&destination!==undefined)return fail('bad-destination','That action has no destination.');
 if(!o.available&&kind!=='find')return fail('unavailable-object',`The ${o.label.toLowerCase()} is not available.`);
 if(source==='call'){
  const need=pressNeed(s),doingOwnNeed=currentPlan(s)&&!s.action.fromUser&&['eat','drink','sleep'].includes(s.action.kind);
  if((need&&kind!==need.kind)||doingOwnNeed){
   const bodyFirst=need?.line??'I’m taking care of something first.';
   s.call.suggestion={kind,target,on,destination,instance:o.instance,until:s.step+1500,notBefore:s.step+60};
   if(!currentPlan(s))s.thinkAt=Math.min(s.thinkAt,s.step);
   return rememberRequest(s,requestId,{...fail('deferred',bodyFirst+' I might come back to that after.'),deferred:true});
  }
 }
 const h=ownership(s);
 if(kind==='pickup'&&h)return fail(h.object===target?'already-held':'hands-full',h.object===target?`I’m already holding the ${o.label.toLowerCase()}.`:'My hand is occupied. I need to put down what I’m holding first.');
 if(['carry','drop','restore'].includes(kind)&&!owns(s,o))return fail('not-held','I’m not holding that object.');
 if(h&&h.object!==target&&handling.has(kind))return fail('hands-full','My hand is occupied. I need to put down what I’m holding first.');
 if(h&&!handling.has(kind)&&!['find','inspect'].includes(kind))return fail('hands-full','I should put the held object down before doing that.');
 if(currentPlan(s)&&s.plan.kind===kind&&s.plan.target===target&&s.plan.on===on&&s.plan.destination===destination){
  return rememberRequest(s,requestId,{...fail('already-planned','I’m already working on that.'),serial:s.plan.serial,epoch:s.plan.epoch});
 }
 const choice={kind,target,on,destination,requestId,callId};
 if(source==='call')s.call.suggestion=null;
 s.goal={kind,target,on,destination,by:'visitor'};
 workspace(s,[planned(s,kind,target,on)],choice);start(s,choice,true);
 // Starting a plan invalidates its predecessor; preserve the new pinned request as the goal.
 s.goal={kind,target,on,destination,by:'visitor'};
 const reply={
  pickup:`I’ll pick up the ${o.label.toLowerCase()} without using it.`,
  carry:`I’ll carry the ${o.label.toLowerCase()} to the ${get(s,destination)?.label?.toLowerCase()??'place'}.`,
  drop:'I’ll look for a clear spot within reach to put it down.',
  restore:'I’ll check whether I can safely put it back where I found it.',
  eat:'I’ll find the apple and eat it if it’s within reach.',drink:'I’ll find the water and take a drink.',
  find:`I’ll look for the ${o.label.toLowerCase()}, then tell you what I actually see.`,sit:'I’ll go to the chair.',
  sleep:'I’ll go to bed.',mirror:'I’ll check the mirror.',switch:'I’ll walk to the lamp switch.',open:'I’ll open the cabinet.',
  close:'I’ll close the cabinet.',inspect:'I’ll walk over and take a closer look.',read:'I’ll open the field notebook and read it.',
  roll:'I’ll roll it along the floor and watch where it stops.',washroom:'I need a minute.',sketch:'I’ll try a page in the notebook.',
 }[kind];
 return rememberRequest(s,requestId,{ok:true,text:reply,serial:s.plan.serial,epoch:s.plan.epoch});
}
function localIntent(s,raw){
 const input=String(raw??'').slice(0,250).trim().toLowerCase();
 const line=input.replace(/^(?:(?:please|can you|could you|would you|will you|now)\s+)+/,'');
 const named=s.objects.find(o=>new RegExp(`\\b${o.id}\\b`).test(line))?.id??(/\bglass\b/.test(line)?'water':null);
 const held=ownership(s)?.object;
 if(/^(?:stop|cancel|wait)(?:[.!?]|\s|$)/.test(line))return {kind:'stop'};
 if(/^(?:pick\s+up|grab|hold|take|collect)\b/.test(line)||/^pick\b[^.!?]+\bup\b/.test(line)){
  return named?{kind:'pickup',target:named}:{reply:'Which object should I pick up?'};
 }
 if(/^carry\b/.test(line)){
  const [from,to]=(line.split(/\bto\b/)),has=s.objects.find(o=>new RegExp(`\\b${o.id}\\b`).test(from))?.id??held;
  const dest=to&&s.objects.find(o=>new RegExp(`\\b${o.id}\\b`).test(to))?.id;
  return has&&dest?{kind:'carry',target:has,destination:dest}:{reply:'What should I carry, and where?'};
 }
 if(/^(?:put|set|place|drop)\b/.test(line)){
  const kind=/\bback\b/.test(line)?'restore':'drop';
  return named||held?{kind,target:named??held}:{reply:'I’m not holding an object to put down.'};
 }
 if(s.call.phase==='answered'&&/\b(?:see|seeing|spot|notice)\s+(?:me|my face)\b/.test(input)){
  if(!s.call.screenVisible)return {reply:'I’m not looking at the screen right now.'};
  if(s.call.signal==null||s.step-s.call.signal.tick>60)return {reply:'I can see the screen, but I’m not getting a picture right now.'};
  return {reply:'There’s a picture on the screen, but I can’t tell whether it’s you yet.'};
 }
 if(/\b(?:did you|was that you|your push|how do you know)\b/.test(input)&&/\b(?:ball|push|move|roll|know)\b/.test(input)){
  const lesson=s.cognition.self.agency?.[0];
  if(lesson?.verdict==='supported')return {reply:'I pushed the ball and watched it start out the way I expected. That’s how I know the push did something.'};
  if(lesson?.verdict==='contradicted')return {reply:'I pushed it, but what I saw didn’t match where I expected it to go. I don’t know why.'};
  if(lesson)return {reply:'I remember pushing it. I didn’t see enough to tell what happened after.'};
 }
 if(/\b(see|visible)\b/.test(input))return {reply:s.observations.length?'I can see '+s.observations.map(id=>get(s,id).label.toLowerCase()).join(', ')+'.':'Nothing clear in front of me right now.'};
 if(/\b(feel|need|feeling|thirsty|hungry|tired)\b/.test(input)&&!named){
  const b=s.body;return {reply:`Hunger ${Math.round(b.hunger*100)}%, thirst ${Math.round(b.thirst*100)}%, fatigue ${Math.round(b.fatigue*100)}%.`};
 }
 if(/\b(thinking|why|doing)\b/.test(input)){
  const f=s.cognition.awareness?.focus;
  if(f)return {reply:`I’m looking again at where I last saw the ${get(s,f.object).label.toLowerCase()}. It changed position, and I don’t know why.`};
  return {reply:s.action.why+'.'};
 }
 if(/\b(remember|recall|notes)\b/.test(input)&&s.cognition.world.notes?.lamp)return {reply:s.cognition.world.notes.lamp.text};
 if(!/^(?:read|open|look|roll|push|turn|switch|drink|sip|eat|bite|go|sleep|nap|lie down|sit|rest|close|shut|find|where|search|locate|inspect|examine)\b/.test(line))return {reply:'Try “pick up the apple”, “drink water”, “sit in the chair”, or “turn the lamp off”.'};
 const kind=(named==='book'&&/\b(read|open|look)\b/.test(line))?'read':(named==='ball'&&/\b(roll|push)\b/.test(line))?'roll':
  named==='lamp'&&/\b(turn|switch|on|off|light)\b/.test(line)?'switch':
  /\b(drink|sip)\b/.test(line)?'drink':/\b(eat|bite)\b/.test(line)?'eat':
  /\b(sleep|bed|nap|lie down)\b/.test(line)?'sleep':/\b(sit|chair|rest)\b/.test(line)?'sit':
  named==='mirror'?'mirror':named==='cabinet'&&/\b(close|shut)\b/.test(line)?'close':
  named==='cabinet'&&/\b(open|look|inspect)\b/.test(line)?'open':
  /\b(find|where|search|locate)\b/.test(line)?'find':
  /\b(look|inspect|examine)\b/.test(line)&&named?'inspect':null;
 if(!kind)return {reply:'I don’t have a matching action for that.'};
 const target=kind==='find'||kind==='inspect'?named??chooseTarget(kind):named&&handling.has(kind)?named:chooseTarget(kind);
 return {kind,target,...(kind==='switch'?{on:!(/\b(off|dark)\b/.test(line))}:{})};
}
export function requestLife(s,text){
 const intent=localIntent(s,text);
 return intent.reply??requestLifePlan(s,intent).text;
}
function endCall(s,reason='hangup'){
 if(s.call.phase!=='ringing'&&s.call.phase!=='answered')return false;
 if(currentPlan(s)&&(s.plan.callId===s.call.id||s.plan.ringId===s.call.id))cancelPlan(s,'call-ended');
 Object.assign(s.call,{phase:'ended',endedAt:s.step,endReason:reason,suggestion:null,signal:null,screenVisible:false,visual:null});
 event(s,'call',reason==='missed'?'The computer stopped ringing.':'The computer call ended.','computer');
 return true;
}
export function deliverCallText(s,text,options={}){
 if(s.call.phase!=='answered')return {ok:false,reason:'call-not-answered',text:'The resident has not answered the computer.'};
 if(options.callId&&options.callId!==s.call.id)return {ok:false,reason:'stale-call',text:'That message belonged to an earlier call.'};
 const line=String(text??'').trim().slice(0,250);
 if(!line)return {ok:false,reason:'empty-line',text:''};
 s.call.inbox.unshift({t:s.time,text:line});if(s.call.inbox.length>8)s.call.inbox.length=8;
 event(s,'call-text','Heard a message through the computer.','computer');
 if(options.plan){
  const r=requestLifePlan(s,{...options.plan,source:'call',callId:options.callId??s.call.id});
  return {ok:r.ok,text:r.text,reason:r.reason,serial:r.serial,epoch:r.epoch};
 }
 const intent=localIntent(s,line);
 return {ok:true,text:intent.reply??'I heard you on the call.',pendingIntent:intent.kind??null};
}
export function interveneLife(s,kind,args={}){
 if(kind==='ring'){
  if(s.call.phase==='ringing'||s.call.phase==='answered')return false;
  s.call={...emptyCall(),id:'call-'+s.nextCall++,phase:'ringing',ringAt:s.step,screen:screenOf(get(s,'computer'))};
  event(s,'call','The computer is ringing.','computer');return true;
 }
 if(kind==='hangup')return endCall(s);
 if(kind==='call-signal'){
  if(s.call.phase!=='answered'||!s.call.screenVisible||args.video!==true||(!s.call.visual?.left&&!s.call.visual?.right))return false;
  s.call.signal={tick:s.step,motion:clamp(typeof args.motion==='number'&&Number.isFinite(args.motion)?args.motion:0),brightness:clamp(typeof args.brightness==='number'&&Number.isFinite(args.brightness)?args.brightness:0)};
  return true;
 }
 const id=typeof args.id==='string'?args.id:'apple',o=get(s,id);
 if(kind==='thirsty'||kind==='hungry'||kind==='tired'){
  const n=kind==='thirsty'?'thirst':kind==='hungry'?'hunger':'fatigue';s.body[n]=.86;
  event(s,'observer',`Observer increased ${n}.`);return true;
 }
 if(kind==='lamp'){s.room.lamp=!s.room.lamp;event(s,'observer',s.room.lamp?'Observer turned on the lamp.':'Observer turned off the lamp.','lamp');return true;}
 if(kind==='forget'){s.cognition.world.beliefs={};event(s,'observer','Observer cleared map beliefs.');return true;}
 if(!movable(o)||owns(s,o)||o.velocity)return false;
 if(kind==='hide'){
  if(!isConsumable(o)||!o.available)return false;const cab=get(s,'cabinet');
  o.contained='cabinet';o.surface=null;o.x=cab.x;o.z=cab.z+.095;o.y=.836;o.revision++;cab.open=false;
  refreshVisibility(s);event(s,'observer',`Observer hid the ${o.label.toLowerCase()} in the closed cabinet.`,o.id);return true;
 }
 if(kind==='move'){
  if(!o.available)return false;
  const next={x:clamp(Number.isFinite(args.x)?args.x:Number.isFinite(args.dx)?o.x+args.dx:-o.x,-4.2,4.2),z:clamp(Number.isFinite(args.z)?args.z:Number.isFinite(args.dz)?o.z+args.dz:-o.z,-3.0,3.0)};
  if(!openFloor(s,next))return false;
  Object.assign(o,next,{y:0,surface:null,contained:null,revision:o.revision+1});refreshVisibility(s);
  event(s,'observer',`Observer moved the ${o.label.toLowerCase()}. No belief was written.`,o.id);return true;
 }
 if(kind==='restock'){
  const place=furniture().find(x=>x.id===id),instance=o.instance+1,revision=o.revision+1;Object.assign(o,place,{instance,revision});refreshVisibility(s);
  event(s,'observer',`Observer restocked the ${o.label.toLowerCase()}.`,o.id);return true;
 }
 return false;
}
export function exportLife(s){
 const out=structuredClone(s);
 delete out.speech;delete out.call;
 return JSON.stringify({version:LIFE_VERSION,savedAt:new Date().toISOString(),state:out});
}
export function importLife(raw){
 if(typeof raw!=='string'||raw.length>300000)throw new TypeError('Invalid Room save.');
 const data=JSON.parse(raw);
 const st=data?.state;
 if(data?.version!==LIFE_VERSION||st?.version!==LIFE_VERSION)throw new TypeError('Unsupported Room save version.');
 if(!st.identity?.id||typeof st.identity.id!=='string'||st.identity.id.length>96||!Array.isArray(st.objects)||![8,9,10,11,12].includes(st.objects.length)||
  !Number.isFinite(st.body?.x)||!Number.isFinite(st.body?.z)||!Number.isFinite(st.body?.yaw)||!Number.isInteger(st.step)||st.step<0||
  !needs.every(k=>Number.isFinite(st.body[k])&&st.body[k]>=0&&st.body[k]<=1)||!st.cognition?.world?.affordances||
  !st.cognition?.world?.beliefs||!Array.isArray(st.events)||!st.action)throw new TypeError('Invalid Room state.');
 const defaults=furniture(),knownIds=new Set(defaults.map(o=>o.id));
 if(st.objects.some(o=>!knownIds.delete(o.id)||!Number.isFinite(o.x)||!Number.isFinite(o.z))||[...knownIds].some(id=>id!=='book'&&id!=='ball'&&id!=='computer'&&id!=='bathroom'))throw new TypeError('Invalid room object.');
 for(const o of defaults)if(knownIds.has(o.id))st.objects.push(o);
 st.cognition.world.notes??={};
 st.cognition.motorMemory=validateReachMemory(st.cognition.motorMemory);
 delete st.cognition.lastReachAdjustment;
 st.cognition.self.agency=Array.isArray(st.cognition.self.agency)?st.cognition.self.agency.filter(e=>e?.kind==='roll'&&['supported','unverified','contradicted'].includes(e.verdict)&&Number.isInteger(e.at)&&e.at>=0&&e.at<=st.step&&Number.isInteger(e.samples)&&e.samples>=0&&e.samples<=24).slice(0,12):[];
 const recalled=st.cognition.awareness?.history;
 st.cognition.awareness=newAwareness(Array.isArray(recalled)?recalled
  .filter(x=>x&&['apple','water','ball'].includes(x.object)&&['confirmed','unresolved','interrupted'].includes(x.result)&&Number.isSafeInteger(x.resolvedAt)&&x.resolvedAt>=0&&x.resolvedAt<=st.step).slice(0,12):[]);
 // A reload is not another sensory sample and must not resurrect attention or motor intents.
 if(st.objects.some(o=>o.id==='ball'&&o.velocity))st.cognition.awareness.ownUntil.ball=st.step+180;
 apartment(st);st.identity=identity(st.identity);st.speech=null;st.call=emptyCall();
 st.body.grip??=defaultGrip();st.body.headYaw??=0;st.body.headPitch??=-.19;st.body.stance??='stand';st.body.handPose??=null;
 for(const o of st.objects){
  if(![o.y??0,o.w,o.l,o.h].every(Number.isFinite)||Math.min(o.w,o.l,o.h)<=0||Math.max(o.w,o.l,o.h)>5)throw new TypeError('Invalid room dimensions.');
  if(o.id==='table'&&o.yaw!==undefined){
   if(!Number.isFinite(o.yaw))throw new TypeError('Invalid table rotation.');
   o.yaw=Math.atan2(Math.sin(o.yaw),Math.cos(o.yaw));
  }
  if(!Number.isSafeInteger(o.instance)||o.instance<1)o.instance=1;
  if(!Number.isSafeInteger(o.revision)||o.revision<0)o.revision=0;
 }
 const flagged=st.objects.filter(o=>o.held);
 const priorAuthority=st.custody!==undefined;
 if(!priorAuthority){
  if(flagged.length>1||flagged[0]?.id!==(st.body.held??undefined))throw new TypeError('Conflicting legacy object custody.');
  const o=flagged[0],h=o?{object:o.id,instance:o.instance,owner:'resident',manual:false,source:{...pos(o),y:o.y,contained:o.contained,surface:o.surface},acquiredAction:st.action.serial??0,epoch:st.action.epoch??0}:null;
  st.custody={holding:h,history:[],next:1};
 }
 const h=st.custody?.holding;
 if(!st.custody||!Array.isArray(st.custody.history)||flagged.length>1||
  (h?(h.owner!=='resident'||!carryable(get(st,h.object))||!get(st,h.object).available||
    get(st,h.object).instance!==h.instance||flagged[0]?.id!==h.object||st.body.held!==h.object||
    ![h.source?.x,h.source?.y,h.source?.z].every(Number.isFinite)):flagged.length||st.body.held))throw new TypeError('Conflicting object custody.');
 st.custody.history=st.custody.history.filter(e=>Number.isSafeInteger(e?.id)&&typeof e.type==='string').slice(0,32);
 const maxTransfer=st.custody.history.reduce((a,e)=>Math.max(a,e.id),0);
 st.custody.next=Math.max(Number.isSafeInteger(st.custody.next)?st.custody.next:1,maxTransfer+1);
 st.actionRequests=(Array.isArray(st.actionRequests)?st.actionRequests:[]).filter(e=>typeof e?.id==='string'&&/^[\w.:-]{1,100}$/.test(e.id)).slice(0,48);
 st.nextCall=Number.isSafeInteger(st.nextCall)?Math.max(st.nextCall,1):1;
 const epoch=Number.isSafeInteger(st.actionEpoch)&&st.actionEpoch>=0?st.actionEpoch:0;
 const serial=Number.isSafeInteger(st.action.serial)&&st.action.serial>=1?st.action.serial:0;
 const legacyPlan=st.plan===undefined&&st.action.kind!=='idle'&&serial&&get(st,st.action.target);
 st.actionEpoch=epoch;
 st.nextAction=Math.max(Number.isSafeInteger(st.nextAction)?st.nextAction:1,serial+1,...st.actionRequests.map(x=>Number.isSafeInteger(x.serial)?x.serial+1:1));
 if(legacyPlan){
  st.action.epoch=epoch;
  st.plan={kind:st.action.kind,target:st.action.target,serial,epoch,instance:get(st,st.action.target).instance,on:st.action.on,destination:st.action.destination};
 }
 if(st.action.kind==='answer'||st.plan?.callId||st.plan?.ringId||(st.action.kind!=='idle'&&!currentObject(st))){
  cancelPlan(st,'reload-illegal');
 }else if(st.action.kind!=='idle'){
  st.plan=Object.freeze({...st.plan});
  if(st.nav&&(!Array.isArray(st.nav.targets)||st.nav.targets.length>160||!Number.isInteger(st.nav.i)||st.nav.i<0||st.nav.i>st.nav.targets.length||
   st.nav.targets.some(p=>!Number.isFinite(p?.x)||!Number.isFinite(p?.z))))st.nav=null;
 }
 syncCustody(st);st.events.length=Math.min(45,st.events.length);refreshVisibility(st);
 return st;
}
