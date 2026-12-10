import test from 'node:test';
import assert from 'node:assert/strict';
import {BeliefNavigation} from './dist/belief-navigation.mjs';
const eye={x:0,y:.4,z:0,yaw:0,pitch:0};
const at=(x,z)=>({x,z});
const known=(depth,bearing=0,elevation=0)=>({visible:true,bearing,elevation,depth,light:.9});
// Truth remains in this fixture, outside the public controller constructor.
test('no pre-reveal plan difference, then measured obstacle and bumped cell alter the next proposal',()=>{
 const a=new BeliefNavigation(),b=new BeliefNavigation(),start=at(0,0),goal=at(2,0);
 const hiddenA=1,hiddenB=1.5,occluder=known(.5);
 a.observe(eye,[occluder],1);b.observe(eye,[occluder],1);
 assert.deepEqual(a.plan(start,goal,1),b.plan(start,goal,1));
 a.observe(eye,[known(hiddenA)],2);b.observe(eye,[known(hiddenB)],2);
 assert.equal(a.status(at(1,0),2),'blocked');assert.equal(b.status(at(1,0),2),'free');
 assert.notDeepEqual(a.plan(start,goal,2),b.plan(start,goal,2));
 b.bump(at(.25,0),3);
 assert.equal(b.status(at(.25,0),3),'blocked');
 assert.ok(!b.plan(start,goal,3).path.some(x=>x.x===.25&&x.z===0));
});
test('darkness and time leave unknowns instead of clear guarantees',()=>{
 const nav=new BeliefNavigation();
 nav.observe(eye,[{...known(1),light:.04}],0);
 assert.equal(nav.status(at(.5,0),0),'unknown');
 assert.equal(nav.plan(at(0,0),at(1,0),0).kind,'explore');
 nav.bump(at(.25,0),1);assert.equal(nav.status(at(.25,0),1202),'unknown');
});
test('when sound floor evidence reaches the goal, the path uses only known cells',()=>{
 const nav=new BeliefNavigation();
 nav.observe(eye,[known(Math.hypot(1,.4),0,-Math.atan(.4))],1);
 // Near-eye ray clearance and floor endpoint have been sampled.
 const plan=nav.plan(at(0,0),at(1,0),1);
 assert.equal(plan.kind,'known-route');
 assert.ok(plan.path.every(p=>nav.status(p,1)==='free'));
});
test('actual anonymous Room 01 rays drive belief navigation; changing a sealed object does not change proposals',async()=>{
 const {emitRoomOptics}=await import('./dist/room-optics.mjs');
 const {newLife}=await import('./dist/life.mjs');
 const fixture=x=>{
  const s=newLife({id:'vision-nav',createdAt:'2026-12-09T00:00:00Z'}),cabinet=s.objects.find(o=>o.id==='cabinet');
  cabinet.open=false;const obj=s.objects.find(o=>o.id==='book');
  Object.assign(obj,{x,contained:cabinet.id,visible:false});
  return s;
 };
 const a=fixture(-2),b=fixture(3),left=emitRoomOptics(a),right=emitRoomOptics(b);
 assert.deepEqual(left,right);
 const eye={x:a.body.x,y:1.69,z:a.body.z,yaw:a.body.yaw,pitch:a.body.headPitch};
 const u=new BeliefNavigation(),v=new BeliefNavigation();
 u.observe(eye,left,1);v.observe(eye,right,1);
 assert.deepEqual(u.plan(a.body,{x:1,z:-1.1},1),v.plan(b.body,{x:1,z:-1.1},1));
});
