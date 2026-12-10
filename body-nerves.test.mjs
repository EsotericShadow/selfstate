import test from 'node:test';
import assert from 'node:assert/strict';
import './touch-fixture.mjs';
import {run} from './search-fixture.mjs';
import {exportLife,importLife,newLife,stepLife} from './dist/life.mjs';
import {penetration,internalSignals} from './dist/body-nerves.mjs';
const fixture={h:.72,edge:.32,across:.66};

test('forearm enabled and muted match until physical contact; only enabled changes the trajectory and remembers',()=>{
 const active=run(fixture),mute=run({...fixture,muteForearm:true});
 assert.ok(active.adjustment?.receptor.includes('.forearm.'));
 const tick=active.adjustment.tick;
 const withoutFeedback=({hit,...rest})=>rest;
 assert.deepEqual(active.trace.filter(p=>p.tick<=tick).map(withoutFeedback),mute.trace.filter(p=>p.tick<=tick).map(withoutFeedback));
 assert.notDeepEqual(active.trace.filter(p=>p.tick>tick&&p.tick<tick+28).map(withoutFeedback),mute.trace.filter(p=>p.tick>tick&&p.tick<tick+28).map(withoutFeedback));
 assert.equal(active.success,true);assert.equal(mute.success,true);
 assert.equal(mute.adjustment,null);assert.equal(mute.s.cognition.motorMemory,undefined);
 assert.ok(active.s.cognition.motorMemory['right:crouch'].lift>0);
 const continued=importLife(exportLife(active.s));
 assert.equal(continued.cognition.lastReachAdjustment,undefined);
 assert.deepEqual(continued.cognition.motorMemory,active.s.cognition.motorMemory);
 // His real forearm (sleeve included) still grazes this edge from a crouch: the next reach lifts higher
 // and touches less, but no lift clears a tabletop above his shoulder (a planning limit, not a touch one).
 const next=run({...fixture,memory:continued.cognition.motorMemory});
 assert.equal(next.success,true);
 assert.ok(next.hit<active.hit);
 assert.ok(next.s.cognition.motorMemory['right:crouch'].lift>active.s.cognition.motorMemory['right:crouch'].lift);
});
test('standing floor generates pressure for heel and sole without collider identity',()=>{
 const s=newLife();let f;
 stepLife(s,1,{onBodySignals:x=>f=x});
 // Every contact standing still is a patch of his shoe soles on the floor, both feet.
 assert.ok(f.contacts.length>8);
 assert.ok(f.contacts.every(r=>/^(left|right)\.(sole|heel|toes|foot\.top)\.skin-\d+$/.test(r.receptor)));
 assert.ok(['left','right'].every(side=>f.contacts.some(r=>r.receptor.startsWith(side+'.sole.'))));
 assert.ok(f.contacts.every(r=>r.pressure>0&&r.normal.y===1&&r.activeArm===false&&!('object' in r)&&!('bodyId' in r)&&!('point' in r)));
 assert.ok(f.self.breath>=0&&f.self.breath<=1);
});
test('axis-aligned contact normals flip and oriented boxes get world-space normals',()=>{
 const b={min:{x:-1,y:0,z:-.25},max:{x:1,y:1,z:.25},yaw:Math.PI/2};
 const c=penetration({x:.27,y:.5,z:0},.038,b);
 assert.ok(c.depth>.016&&c.depth<.020);
 assert.ok(c.normal.x>.99);
 assert.equal(penetration({x:.39,y:.5,z:0},.038,b),null);
});
test('proprioception reads the resident’s joint configuration without scene state',()=>{
 const frame={fatigue:.4,thirst:.7,hunger:.55,breath:.2,handPose:{ok:true,side:'right',reach:.36,elbowBend:1.2}};
 assert.deepEqual(internalSignals(frame),{fatigue:.4,thirst:.7,hunger:.55,breath:.2,limb:{side:'right',extension:.36/.57,flexion:1.2/Math.PI},neck:{turn:null,tilt:null}});
});
test('playable isolated reach demo uses the real engine and reproduces the paired outcome',async()=>{
 const {beginReachTrial}=await import('./dist/reach-trial.mjs');
 const {readFileSync}=await import('node:fs');
 const weights=JSON.parse(readFileSync(new URL('dist/checkpoint.json',import.meta.url)));
 const finish=trial=>{let a;for(let i=0;i<340;i++)a=trial.step();return a};
 const a=finish(beginReachTrial(weights)),b=finish(beginReachTrial(weights,{muteForearm:true}));
 assert.equal(a.adjustment.tick,142);assert.equal(b.adjustment,null);
 assert.ok(a.result&&b.result);assert.ok(a.memory);
 const c=finish(beginReachTrial(weights,{memory:a.memory}));
 assert.ok(c.madeContact<a.madeContact);
});
test('sustained floor contact carries cold or warm stimulus without revealing material metadata',()=>{
 function feel(temp){
  const s=newLife();s.room.floorC=temp;let packet;
  for(let i=0;i<13;i++)stepLife(s,1,{onBodySignals:f=>{packet=f.contacts.find(x=>x.receptor.startsWith('right.sole.'));}});
  return packet;
 }
 const cold=feel(10),warm=feel(38);
 assert.ok(cold.thermal<-.2);assert.ok(warm.thermal>.1);
 assert.equal(Object.hasOwn(cold,'temperatureC'),false);
 assert.equal(Object.hasOwn(cold,'material'),false);
});
