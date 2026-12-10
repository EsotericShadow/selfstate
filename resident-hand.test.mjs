import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {newLife,stepLife,requestLifePlan,exportLife,importLife} from './dist/life.mjs';
import {residentHandFrames} from './dist/resident-hand-input.mjs';
import {tickBrain} from './dist/learned-resident.mjs';
const weights=JSON.parse(readFileSync(new URL('./dist/checkpoint.json',import.meta.url)));
const identity={id:'room-test',createdAt:'2026-12-09T00:00:00Z'};
const item=(s,id)=>s.objects.find(o=>o.id===id);
const basin=(edge)=>{
 const s=newLife(identity),t=item(s,'table'),w=item(s,'water');
 s.body.thirst=.85;
 if(edge!==undefined)Object.assign(w,{y:t.h+.02,z:t.z+t.l/2-edge});
 return s;
};
function run(s,manual,{trained=true}={}){
 const t=item(s,'table'),before={...t},traces=[],directions=[],phases=new Set(),sources=new Set();
 const options={onContacts:p=>traces.push(...p),...(manual?{handsAtStep:manual}:{})};
 if(trained){tickBrain(s,null);s.learnedResident.random=2026;}
 for(let i=0;i<350;i++){
  if(trained)tickBrain(s,weights);stepLife(s,1,options);
  if(s.action.kind!=='idle')sources.add(s.action.fromUser?'requested':s.action.kind);
  if(s.body.handPose)phases.add(s.body.handPose.phase);
  const h=residentHandFrames(s.body)[0];if(h)directions.push(h);
 }
 return {before,t,traces,directions,phases,sources};
}
test('stock room: a thirsty resident chooses water, extends an arm, drinks and does not shove table',()=>{
 const s=basin(),r=run(s);
 assert.ok(r.sources.has('drink'));assert.ok(r.phases.has('approach'));assert.ok(r.phases.has('lift'));
 assert.ok(r.directions.length>32);
 assert.equal(s.cognition.outcome.success,true);assert.ok(s.body.thirst<.30);
 assert.deepEqual(r.t,r.before);assert.deepEqual(r.traces,[]);
 assert.equal(requestLifePlan(s,{kind:'push',target:'table'}).ok,false);
});
test('near-edge water: an autonomous reach contacts the rim, nudges it and still completes thirst goal',()=>{
 const s=basin(.06),r=run(s);
 assert.deepEqual([...r.sources],['drink']);
 assert.ok(r.traces.some(c=>c.phase==='begin'&&c.normalImpulseNs>0));
 assert.ok(r.traces.some(c=>c.phase==='end'&&c.normalImpulseNs===0));
 assert.ok(Math.hypot(r.t.x-r.before.x,r.t.z-r.before.z)>.00008);
 assert.ok(Math.abs(r.t.yaw)>.00009);
 assert.equal(s.cognition.outcome.success,true); assert.equal(item(s,'water').servings,2);
 assert.ok(r.traces.every(c=>c.bodyId==='table'&&!('material' in c)&&!('texture' in c)));
});
test('manual input owns both hands even if the controller has no sample',()=>{
 const s=basin(.06),r=run(s,()=>[]);
 assert.ok(r.phases.has('approach'));
 assert.deepEqual(r.traces,[]);assert.deepEqual(r.t,r.before);
 assert.ok(s.cognition.outcome.success);
});
test('handover ends resident contacts without borrowing a fingertip trajectory',()=>{
 const s=basin(.06);const observed=[];const collect=x=>observed.push(...x);
 for(let i=0;i<300&&!observed.some(c=>c.phase==='begin');i++)stepLife(s,1,{onContacts:collect});
 const id=observed.find(c=>c.phase==='begin')?.contactId;assert.ok(id);
 const received=[];stepLife(s,1,{handsAtStep:()=>[],onContacts:x=>received.push(...x)});
 assert.ok(received.some(c=>c.contactId===id&&c.phase==='end'&&c.normalImpulseNs===0));
});
test('mid-reach reload recovers a drink without persisting motor interpolation',()=>{
 let s=basin();for(let i=0;i<260&&s.body.handPose?.phase!=='approach';i++)stepLife(s);
 assert.equal(s.body.handPose?.phase,'approach');
 const saved=exportLife(s);
 assert.ok(!JSON.stringify(saved).includes('armReach'));
 s=importLife(saved);assert.ok(s);run(s,null,{trained:false});
 assert.equal(s.cognition.outcome.success,true);
});
test('manual frames are never inferred from unrelated or malformed pose data',()=>{
 assert.deepEqual(residentHandFrames({yaw:0,handPose:{ok:true,phase:'inspect'}}),[]);
 assert.deepEqual(residentHandFrames({yaw:0,handPose:{ok:false,phase:'grasp'}}),[]);
});
