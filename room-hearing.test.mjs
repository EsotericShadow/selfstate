import test from 'node:test';
import assert from 'node:assert/strict';
import {generateTransient,captureBinaural,analyzeBinaural,HEARING_RATE,HEARING_DURATION_MS} from './dist/room-hearing.mjs';

const world=(yaw=0,objects=[],headYaw=0)=>({
 step:725, body:{x:0,y:0,z:0,yaw,headYaw,headPitch:-.1,pose:'idle',stance:'stand'}, objects,
});
const tap=generateTransient('tap',42);
const source=(z,rest={})=>({position:{x:1.05,y:1.4,z},samples:tap,...rest});
const direct=(state,sources)=>captureBinaural(state,sources,{reflect:false});
const estimates=(state,sources)=>analyzeBinaural(direct(state,sources));

test('the empty room emits a bounded silent binaural recording and no semantic evidence',()=>{
 const f=captureBinaural(world(),[]);
 assert.deepEqual(Object.keys(f).sort(),['left','right','sampleRate','tick']);
 assert.equal(f.sampleRate,HEARING_RATE);
 assert.equal(f.left.length,HEARING_RATE*HEARING_DURATION_MS/1000);
 assert.equal(f.tick,725);
 assert.ok(f.left.every(v=>v===0)&&f.right.every(v=>v===0));
 const heard=analyzeBinaural(f);
 assert.equal(heard.heard,false);assert.equal(heard.bearing,'unknown');
 assert.equal(heard.bearingDeg,null);assert.equal(heard.level,0);
});
test('left-right acoustic mirroring matches waveform ears and reverses inferred bearing',()=>{
 const a=direct(world(),[source(-1.4)]),b=direct(world(),[source(1.4)]);
 assert.deepEqual(a.left,b.right);assert.deepEqual(a.right,b.left);
 const l=analyzeBinaural(a),r=analyzeBinaural(b);
 assert.equal(l.bearing,'left');assert.equal(r.bearing,'right');
 assert.ok(l.arrivalSkewMs>.10);assert.ok(r.arrivalSkewMs<-.10);
 assert.ok(Math.abs(l.bearingDeg+r.bearingDeg)<=5);
 assert.equal(l.level,r.level);
});
test('turning the resident changes relative bearing without moving the sound',()=>{
 const s=source(1.4);
 assert.equal(estimates(world(),[s]).bearing,'right');
 assert.equal(estimates(world(Math.PI),[s]).bearing,'left');
 assert.equal(estimates(world(0,[],1.15),[source(.45)]).bearing,'left');
});
test('more distance reduces recorded level and postpones the first pressure change',()=>{
 const close=direct(world(),[source(0)]),far=direct(world(),[source(0,{position:{x:4,y:1.4,z:0}})]);
 assert.ok(close.left.findIndex(v=>Math.abs(v)>.002)<far.left.findIndex(v=>Math.abs(v)>.002));
 assert.ok(analyzeBinaural(close).level>2*analyzeBinaural(far).level);
 assert.equal(analyzeBinaural(close).bearing,'near-center');
});
test('solid geometry muffles and reduces brightness even if that surface is not optically visible',()=>{
 const blocker={id:'private-part',x:.48,y:0,z:0,w:.22,l:1.22,h:2.24,solid:true,visible:false,available:true};
 const open=estimates(world(),[source(0)]),covered=estimates(world(0,[blocker]),[source(0)]);
 const nonPhysical=estimates(world(0,[{...blocker,solid:false}]),[source(0)]);
 assert.ok(covered.heard);
 assert.ok(covered.level<open.level*.48);
 assert.ok(covered.spectrum[2]<open.spectrum[2]);
 assert.deepEqual(nonPhysical,open);
});
test('reflections follow the first arrival, rather than supplying a duplicate hidden source',()=>{
 const s={...source(1.1),samples:new Float32Array([1,.5,.25])};
 const a=captureBinaural(world(),[s],{reflect:false}),b=captureBinaural(world(),[s]);
 const onset=a.left.findIndex(v=>Math.abs(v)>.0001);
 assert.ok(onset>=0);assert.equal(onset,b.left.findIndex(v=>Math.abs(v)>.0001));
 assert.ok(b.left.some((v,i)=>i>onset+25&&Math.abs(v)>.0001&&a.left[i]===0));
});
test('perception ignores simulator identities, labels and coordinates in boundary fixtures',()=>{
 const s=source(1.3,{id:'secret',kind:'unobserved',label:'forbidden'});
 const a=captureBinaural(world(),[s]),b=captureBinaural(world(),[{...s,id:'another',label:'unavailable',kind:'fiction'}]);
 assert.deepEqual(a,b);
 const inferred=analyzeBinaural({...a,truth:{source:'secret',x:17}});
 assert.deepEqual(inferred,analyzeBinaural(a));
 for(const forbidden of ['source','id','label','position','distance','material'])
  assert.ok(!Object.hasOwn(inferred,forbidden));
 assert.ok(inferred.spectrum.every(x=>x>=0&&x<=1));
});
test('new transient synthesis is deterministic and multiple loud sources remain bounded',()=>{
 assert.deepEqual(generateTransient('knock',29),generateTransient('knock',29));
 assert.notDeepEqual(generateTransient('knock',29),generateTransient('knock',30));
 const many=captureBinaural(world(),Array.from({length:12},()=>source(0)));
 assert.ok(many.left.every(x=>Math.abs(x)<=.981)&&many.right.every(x=>Math.abs(x)<=.981));
 assert.throws(()=>captureBinaural(world(),Array.from({length:13},()=>source(0))),TypeError);
 assert.throws(()=>analyzeBinaural({sampleRate:HEARING_RATE,left:[1],right:[1]}),TypeError);
});
