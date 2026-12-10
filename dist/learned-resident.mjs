import {apartment} from './apartment-state.mjs';
import {emptyPreference,learnConsequence,scoreOptional} from './acquired.mjs';
import {A,L,F,draw,read,zeros} from './brain.mjs';
import {requestLifePlan} from './life.mjs';
export const actions=[[null,null],['drink','water'],['eat','apple'],['sit','chair'],['sleep','bed'],['washroom','bathroom'],['read','book'],['sketch','book'],['roll','ball']];
const dimensions=['thirst','hunger','fatigue','energy'];
export const values=s=>dimensions.map(k=>s.body[k]);
const neutral=()=>({latent:zeros(L),prev:zeros(A),previousError:0,last:null,count:0,next:0,random:24198});
function saved(s){
 let m=s.learnedResident;
 if(!m||m.latent?.length!==L||!m.latent.every(Number.isFinite)||m.prev?.length!==A||!m.prev.every(Number.isFinite)||
    !Number.isInteger(m.count)||m.count<0||!Number.isInteger(m.next)||!Number.isInteger(m.random)||!Number.isFinite(m.previousError))m=s.learnedResident=neutral();
 return m;
}
const interests=['read','sketch','roll'];
const pad=a=>[...a,...zeros(F)].slice(0,F);
export function observePreference(s){
 const history=s.preference??=emptyPreference(),outcome=s.cognition.outcome;
 if(typeof s.preferenceSeen!=='number')s.preferenceSeen=-1;
 if(!outcome||s.preferenceSeen===outcome.tick||!interests.includes(outcome.kind))return;
 s.preferenceSeen=outcome.tick;
 learnConsequence(history,{affordance:outcome.kind,tick:outcome.tick,episode:Math.floor(outcome.tick/1800),
  provenance:'direct-world',evidenceId:'outcome:'+outcome.tick,
  delta:{comfort:outcome.success?(outcome.effects.engagement??.12):-.18,competence:outcome.success?.14:-.22},cost:.04});
}
export function stream(s,m){
 const ids=['water','apple','chair','bed','bathroom','book','ball'], belief=s.cognition.world.beliefs,a=apartment(s);
 const ranked=scoreOptional(s.preference??emptyPreference(),interests,{comfort:.72,competence:.28});
 const v=id=>ranked.find(p=>p.id===id);
 return [
 pad([...values(s),a.bladder,a.stress,a.boredom,s.body.breath??0,Math.sin(s.body.headYaw??0)]),
 pad([...ids.map(k=>Number(s.observations.includes(k))),Number(s.room.lamp),Math.cos(s.body.yaw)]),
 pad([...ids.map(k=>belief[k]?.confidence??0),Number(Boolean(s.body.held))]),
 pad([...m.prev,Math.max(-1,Math.min(1,m.previousError)),Number(s.cognition.outcome?.success===true)]),
 pad([...interests.map(k=>v(k)?.value??0),...interests.map(k=>v(k)?.confidence??0),Math.min(1,a.sketches/6),Math.min(1,a.readings/6)]),
 ];
}
export function tickBrain(s,w){
 // Engage the kernel switch even if weights fail to load. Never silently pick the old policy.
 s.externalPolicy=true;
 observePreference(s);
 const m=saved(s);
 if(!w||s.step<m.next||s.action.kind!=='idle')return null;
 if(m.last?.before?.length===4&&m.last?.mean?.length===4)
  m.previousError=values(s).reduce((v,x,i)=>v+Math.abs(x-m.last.before[i]-m.last.mean[i]),0)/4;
 const t=read(w,stream(s,m),m.latent);
 m.random=(Math.imul(1664525,m.random>>>0)+1013904223)>>>0;
 const a=draw(t.p,m.random/4294967296), [kind,target]=actions[a];
 let accepted=true;
 if(a)accepted=requestLifePlan(s,{kind,target,source:'workspace'}).ok;
 if(a&&accepted){s.action.why='Selected by the trained controller';s.action.fromUser=false;}
 m.latent=t.h;m.prev=zeros(A);m.prev[a]=1;m.next=s.step+480;m.count++;
 m.last={at:s.step,kind:kind??'wait',accepted,p:t.p,attention:t.attention,mean:t.forecasts[a].mean,before:values(s)};
 return m.last;
}
