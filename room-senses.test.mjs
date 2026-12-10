import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {estimateTouch,estimateBody,readMotorIntent} from './dist/room-senses.mjs';
import {Interior} from './dist/perception.mjs';
import {bindLandmarks,detailedMesh} from './dist/resident-landmarks.mjs';
import './touch-fixture.mjs';
import {beginReachTrial} from './dist/reach-trial.mjs';
import {emitRoomOptics} from './dist/room-optics.mjs';
const read=f=>JSON.parse(readFileSync(new URL('./dist/'+f,import.meta.url)));
const mesh=read('resident-mesh.json'), landmark=bindLandmarks(mesh);
const newMind=()=>new Interior({mesh:detailedMesh(mesh),landmarks:landmark});
const raw={tick:1,receptor:'right.forearm.surface-2',pressure:.3712,slip:.161,thermal:-.277,
 normal:{x:1,y:0,z:0},worldPoint:{x:2.069151,y:.45,z:.10},bodyId:'table',activeArm:true};
test('workspace refuses raw packets and forged copy, accepts only an estimate from the sensory layer',()=>{
 const mind=newMind(),e=estimateTouch(raw);
 assert.throws(()=>mind.acceptEstimate(raw));assert.throws(()=>mind.acceptEstimate({...e}));
 const cell=mind.acceptEstimate(e);
 assert.equal(cell.pressure,.38);
 assert.equal(cell.slip,.15);
 assert.equal(cell.thermal,-.30);
 assert.ok(cell.confidence<1);
 assert.equal(cell.address.frame,'body');
 for(const k of ['normal','worldPoint','bodyId','activeArm'])assert.ok(!Object.hasOwn(cell,k));
 assert.notEqual(cell.address.X,raw.worldPoint.x);
});
test('small variations and different hidden object IDs create identical tactile evidence',()=>{
 const a=estimateTouch(raw),b=estimateTouch({...raw,bodyId:'chair',pressure:.3741,normal:{x:0,y:1,z:0}});
 assert.deepEqual(a,b);
});
test('intended reach remains separate from what joints report, never fills an unknown body pose',()=>{
 const m=newMind();
 const intended={phase:'approach',side:'right',target:'water',goal:[1,2,3]};
 const first=m.body({fatigue:.4372,limb:null},intended,1);
 assert.equal(first.self.fatigue,.45);
 assert.equal(first.limb,null);assert.equal(first.agreement,'unconfirmed');
 assert.deepEqual(first.efference,{kind:'approach',side:'right'});
 const second=m.body({limb:{side:'left',extension:.615,flexion:.484,wrist:[1,2,3]}},intended,2);
 assert.equal(second.limb.extension,.6);
 assert.equal(second.limb.flexion,.5);
 assert.equal(second.agreement,'different-side');
 assert.ok(!Object.hasOwn(second.limb,'wrist')); assert.equal(m.lastBodyEstimate,second);
 assert.equal(estimateBody({limb:null},readMotorIntent({phase:'fly',side:'left'}),3).efference,null);
});
test('vision workspace record includes uncertainty from optical returns, not source geometry',()=>{
 const m=newMind();
 const hits=m.vision([{bearing:0,elevation:0,depth:1.332,light:.8,visible:true,objectId:'hidden-unique'}],1);
 assert.equal(hits[0].xyz[2],1.3);
 assert.equal(m.broadcast(1)[0].precision,.1);
 assert.ok(!Object.hasOwn(m.broadcast(1)[0],'objectId'));
});
test('one physical trial still distinguishes masked forearm even after sensory approximation',()=>{
 const weights=read('checkpoint.json');
 const on=beginReachTrial(weights),off=beginReachTrial(weights,{muteForearm:true});
 for(let i=0;i<340;i++){on.step();off.step();}
 assert.equal(on.read().adjustment.tick,142);
 assert.equal(off.read().adjustment,null);
 assert.ok(on.read().result&&off.read().result);
 const rays=emitRoomOptics({body:on.read().body,room:{lamp:true},objects:[on.read().table]});
 assert.equal(rays.length,49);
});
