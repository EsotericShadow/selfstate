import test from 'node:test';
import assert from 'node:assert/strict';
import {newLife,stepLife,requestLifePlan} from './dist/life.mjs';
import {palmPose} from './dist/hand-rig.mjs';
import {sceneGeometry,segmentBox} from './dist/body-geometry.mjs';

const joints={index:{},middle:{},ring:{},little:{mcp:16},thumb:{cmcOpposition:10,mcp:22}};
function run({offset=0,depth=.027,ticks=65, obstacle=false, symmetrical=true}={}){
 const sim=newLife();sim.externalPolicy=true;
 const t=sim.objects.find(o=>o.id==='table'),x=t.x,z=t.z,y=t.h-.043,apple=sim.objects.find(o=>o.id==='apple');
 const originalApple=apple.x;
 if(obstacle)sim.objects.push({id:'qa-block',x:x+t.w/2+.125,z,w:.12,l:1.9,h:.8,available:true,solid:true});
 const maxTip=Math.max(...Object.values(palmPose(joints)).map(({pad})=>pad.z));
 const contacts=[];
 for(let i=0;i<ticks;i++){
  const move=Math.min(i*.0035,.05+depth);
  const wrist={x:x-t.w/2-maxTip-.05+move,y,z:z+offset};
  stepLife(sim,1,{handsAtStep:()=>i<ticks-8?(symmetrical?
   [{side:'left',wrist:{...wrist,z:wrist.z-.046},yaw:0,joints},{side:'right',wrist:{...wrist,z:wrist.z+.046},yaw:0,joints}]:
   [{side:'right',wrist,yaw:0,joints}]):[],onContacts:c=>contacts.push(...c)});
 }
 return {t,x,z,sim,contacts,apple,originalApple};
}

test('no push ability or table affordance is exposed; stock policy leaves the table still',()=>{
 const s=newLife(),t=s.objects.find(o=>o.id==='table'),initial=structuredClone(t);
 assert.equal(requestLifePlan(s,{kind:'push',target:'table'}).ok,false);
 stepLife(s,240);
 assert.deepEqual(t,initial);
});

test('rig swept in air generates no load or table motion',()=>{
 const {t,x,contacts}=run({depth:-.026});
 assert.equal(t.x,x);assert.deepEqual(contacts,[]);
});

test('light physical fingertip contact under floor friction leaves table still',()=>{
 const {t,x,contacts}=run({depth:-.006});
 assert.ok(contacts.some(c=>c.phase==='begin'&&c.normalImpulseNs>0));
 assert.ok(Math.abs(t.x-x)<.001, t.x-x);
});

test('centered two-hand push slides, carrying objects on the tabletop',()=>{
 const {t,x,contacts,apple,originalApple}=run();
 assert.ok(t.x-x>.018,t.x-x);
 assert.ok(Math.abs(t.yaw??0)<.006,t.yaw);
 assert.ok(apple.x-originalApple>.018);
 assert.ok(contacts.some(c=>c.phase==='end'&&c.normalImpulseNs===0));
 assert.equal(new Set(contacts.filter(c=>c.phase==='begin').map(c=>c.digit)).size>=3,true);
 for(const c of contacts){
  assert.equal(c.bodyId,'table');assert.equal(c.link,'distal');assert.equal(c.dt,1/60);
  assert.ok(c.normal.x<-.99); // impulse on the hand, opposite the direction of the push
  assert.equal('material' in c,false);
 }
});

test('off-center push applies a turning moment, and geometry follows the same rotation',()=>{
 const {t,sim}=run({offset:.29,depth:.12,ticks:112});
 assert.ok(Math.abs(t.yaw??0)>.01,t.yaw);
 const g=sceneGeometry(sim.objects).find(o=>o.id==='table'&&o.part==='tabletop');
 assert.equal(g.yaw,t.yaw);
 assert.notEqual(segmentBox({x:t.x-2,y:.74,z:t.z},{x:t.x+2,y:.74,z:t.z},g),null);
});

test('an obstacle blocks a real hand push without overlapping the tabletop',()=>{
 const free=run({depth:.174,ticks:125}), blocked=run({depth:.174,ticks:125,obstacle:true});
 const a=blocked.t,xr=Math.abs(Math.cos(a.yaw??0))*a.w*.5+Math.abs(Math.sin(a.yaw??0))*a.l*.5;
 assert.ok(free.t.x>blocked.t.x+.04,[free.t.x,blocked.t.x]);
 assert.ok(a.x+xr<=blocked.x+a.w/2+.065+1e-6);
});

test('a sample that teleports into the surface cannot move the table',()=>{
 const sim=newLife();sim.externalPolicy=true;
 const t=sim.objects.find(o=>o.id==='table'),x=t.x;
 const feed=wrist=>({handsAtStep:()=>[{side:'right',wrist,yaw:0,joints}],
  onContacts:c=>assert.fail(`unexpected collision: ${JSON.stringify(c)}`)});
 stepLife(sim,1,feed({x:x-2,y:.74,z:t.z}));
 stepLife(sim,1,feed({x:x-t.w/2-.116,y:.74,z:t.z}));
 assert.equal(t.x,x);
});
