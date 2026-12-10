import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {newLife,stepLife,requestLifePlan,exportLife} from './dist/life.mjs';
import {Interior} from './dist/perception.mjs';
import {bindLandmarks,detailedMesh} from './dist/resident-landmarks.mjs';
import {createSensoryDialogue} from './dist/sensory-dialogue.mjs';
import {createSensoryStream} from './dist/sensory-stream.mjs';
const mesh=JSON.parse(readFileSync(new URL('./dist/resident-mesh.json',import.meta.url)));
const make=()=>{
 const s=newLife({id:'stream-proof',createdAt:'2026-12-09T00:00:00Z'});
 s.externalPolicy=true;
 const dialogue=createSensoryDialogue();
 const interior=new Interior({mesh:detailedMesh(mesh),landmarks:bindLandmarks(mesh)});
 const stream=createSensoryStream({interior,dialogue});
 const advance=(n=1)=>stepLife(s,n,{onContacts:p=>stream.contacts(s,p),onBodySignals:f=>stream.sample(s,f)});
 return {s,stream,dialogue,advance};
};
test('actual simulation walk produces aligned sight, hearing and body, then hearing expires',async()=>{
 const {s,stream,dialogue,advance}=make();
 advance(1);
 assert.equal(stream.read().eyes.tick,1);
 assert.equal(stream.read().body.address.N,1);
 assert.equal(stream.read().heard,null);
 const started=requestLifePlan(s,{kind:'sit',target:'chair',source:'workspace'});
 assert.ok(started.ok,started.text);
 const trace=[];
 let sound=null;
 for(let i=0;i<300;i++){
  advance();
  const r=stream.read();
  if(r.heard?.address.N===r.tick){
   sound=r.heard;trace.push({tick:r.tick,eyes:r.eyes,bodyTick:r.body.address.N,bearing:sound.bearing,confidence:sound.confidence,events:r.events});
   const reply=await dialogue.reply('Did you hear a sound?',{tick:s.step});
   assert.match(reply.text,/I heard a .*sound/);
   assert.equal(reply.live,false);
  }
 }
 assert.ok(trace.length>=2);
 assert.ok(trace.every(e=>e.tick>=e.eyes.tick&&e.tick-e.eyes.tick<18&&e.tick-e.bodyTick<9));
 assert.ok(trace.every(e=>e.events.at(-1).channels.includes('Hearing')));
 assert.notEqual(s.body.pose,'walk');
 assert.equal(stream.read().heard,null);
 assert.ok(stream.read().events.length<=12);
 assert.doesNotMatch(JSON.stringify(stream.read()),/"(?:samples|objects|origin|position|sourceId|distance|rgba|waveform)"\s*:/);
 assert.doesNotMatch(JSON.stringify(exportLife(s)),/"(?:sensoryStream|hearing-estimate)"/);
 if(process.env.STREAM_RECEIPT)writeFileSync(process.env.STREAM_RECEIPT,JSON.stringify(trace,null,2));
});
test('stationary walk pose and a large position jump do not synthesize a step',()=>{
 const {s,stream}=make();s.body.pose='walk';
 for(let t=1;t<35;t++){
  s.step=t;if(t===14)s.body.x+=4;
  stream.sample(s,{tick:t,contacts:[],self:{}});
 }
 assert.equal(stream.read().heard,null);
 assert.throws(()=>stream.sample(s,{tick:s.step,contacts:[],self:{}}),/ordered/);
});
test('hearing dialogue ignores labels, downgrades direction, and separates recall',async()=>{
 const d=createSensoryDialogue();
 d.observe({tick:1,hear:[{bearing:'right',level:.6,confidence:.2,object:'hidden refrigerator',xyz:[1,2,3]}]});
 assert.equal((await d.reply('What did you hear?',{tick:1})).text,'I heard a moderate sound.');
 assert.equal((await d.reply('What did you hear?',{tick:92})).text,'I remember hearing a moderate sound.');
});

test('audio monitor is muted by default, bounded, and mute stops in-flight audio', async()=>{
 const {createRoomMonitor}=await import('./dist/room-monitor.mjs');
 const nodes=[], gains=[], changes=[], channels=[];
 class Context {
  state='suspended';destination={};
  async resume(){this.state='running';}
  createGain(){const a={gain:{value:0},connect(){}};gains.push(a);return a;}
  createBuffer(n,length,rate){
   assert.deepEqual([n,length,rate],[2,2,16000]);
   return {copyToChannel(data,i){channels.push([i,...data]);}};
  }
  createBufferSource(){
   const n={connect(){},disconnect(){},start(){},stop(){this.onended();}};nodes.push(n);return n;
  }
 }
 const monitor=createRoomMonitor(Context,v=>changes.push(v));
 const w={left:new Float32Array([.25,0]),right:new Float32Array([0,.25]),sampleRate:16000};
 monitor.play(w);assert.equal(nodes.length,0);
 assert.equal(await monitor.enable(),true);
 for(let i=0;i<6;i++)monitor.play(w);
 assert.equal(nodes.length,4);
 assert.deepEqual(channels.slice(0,2),[[0,.25,0],[1,0,.25]]);
 monitor.mute();monitor.play(w);
 assert.equal(gains[0].gain.value,0);
 assert.equal(nodes.length,4);
 assert.deepEqual(changes,[true,false]);
});
