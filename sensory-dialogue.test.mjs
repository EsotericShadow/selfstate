import test from 'node:test';
import assert from 'node:assert/strict';
import {createSensoryDialogue} from './dist/sensory-dialogue.mjs';
import {decodeRetina,Interior} from './dist/perception.mjs';
const visual=decodeRetina([{visible:true,bearing:0,elevation:0,depth:1.34,light:.8}])[0];
const makeSample=region=>({region,strength:.87,source:'solver'});
test('forward only a closed, approximate sensory snapshot, not world coordinates or labels',async()=>{
 let passed;
 const d=createSensoryDialogue({generate:arg=>{
  passed=arg;
  return {reply:'There’s a shape ahead, a short distance away.',evidenceIds:[arg.evidence[0].id]};
 }});
 d.observe({tick:10,vision:[{...visual,objectId:'oracle-cellar',label:'Well Kept Secret',x:99,z:-96,
 world:{x:712,contents:['PASSWORD']},material:'glass',address:{secret:22}}],objects:['forbidden'],thought:'debug data'});
 const answer=await d.reply('What can you see?',{tick:10});
 assert.equal(answer.source,'injected-preview');
 assert.equal(answer.live,false);
 assert.deepEqual(Object.keys(passed).sort(),['evidence','outputContract','question','signal']);
 assert.deepEqual(Object.keys(passed.evidence[0]).sort(),['confidence','direction','id','range','sense','status'].sort());
 assert.match(JSON.stringify(passed.evidence),/a short distance away/);
 assert.doesNotMatch(JSON.stringify(passed.evidence),/oracle|secret|glass|xyz|address|1\.34|712|bear/i);
 assert.ok(Object.isFrozen(passed.evidence[0]));
});
test('empty and blocked sensor packets cannot produce an identification or quote oracle data',async()=>{
 let calls=0;
 const blocked=decodeRetina([{visible:false,bearing:0,elevation:0,depth:1.34,light:1}]);
 const d=createSensoryDialogue({generate(){calls++;throw Error('should not be called');}});
 d.observe({tick:1,vision:blocked,touch:[{...makeSample('left.forearm'),source:'fixture'},makeSample('left.sensor-password')]});
 assert.match((await d.reply('What do you see?')).text,/don’t have enough/);
 assert.match((await d.reply('Anything on your forearm?')).text,/don’t have enough/);
 assert.equal(calls,0);
});
test('lost visual return becomes recalled, with explicit uncertainty, then expires',async()=>{
 const d=createSensoryDialogue();
 d.observe({tick:10,vision:[visual]});
 assert.match((await d.reply('What can you see?')).text,/I can make out/);
 d.observe({tick:11,vision:[]});
 assert.match((await d.reply('What can you see?')).text,/I remember.*can’t tell if it’s still there/);
 assert.match((await d.reply('What can you see?',{tick:18011})).text,/don’t have enough/);
});
test('real-shaped Interior sensation enters preview without creating a motor or speech capability',async()=>{
 const i=new Interior({landmarks:{body:[{id:'left.forearm.test',region:'left.forearm',XYZ:[110,91,89]}]}});
 const sensation=i.landmarkContact('left.forearm.test',{tick:7,pressure:.84});
 const d=createSensoryDialogue();
 d.observe({tick:7,touch:[sensation],self:[{channel:'thirst',level:.86}]});
 const a=await d.reply('What do you feel on your forearm?');
 const b=await d.reply('Are you thirsty?');
 assert.match(a.text,/strong sensation on my left forearm/);
 assert.match(b.text,/thirst feels high/);
 assert.deepEqual(Object.keys(a),['text','source','live','evidenceIds']);
 assert.ok(!('action' in d));assert.ok(!('voice' in d));
});
test('unknown references, tool payloads, and unsupported output shapes fall back to known text',async()=>{
 let n=0;
 const d=createSensoryDialogue({generate:({evidence})=>{
  n++;
  if(n===1)return {reply:'I saw an actual hidden lamp.',evidenceIds:['made-up']};
  if(n===2)return {reply:'Move the hand now.',evidenceIds:[evidence[0].id],action:{kind:'move'}};
  return {reply:'<iframe src="https://oracle.invalid"></iframe>',evidenceIds:[evidence[0].id]};
 }});
 d.observe({tick:0,touch:[makeSample('right.forearm')]});
 for(let i=0;i<3;i++){
  const a=await d.reply('What do you feel on the forearm?');
  assert.equal(a.source,'local-preview');assert.match(a.text,/right forearm/);
 }
 assert.equal(n,3);
});
test('private diagnostics are bounded and excluded from the generator, spoken reply, and caller data',async()=>{
 let input;
 const d=createSensoryDialogue({generate:p=>{input=p;return {reply:'A signal on my left forearm.',evidenceIds:[p.evidence[0].id]};}});
 for(let tick=0;tick<100;tick++) d.observe({tick,touch:[makeSample('left.forearm')],private:'should not appear',thought:'hidden reasoning'});
 const a=await d.reply('Forearm pressure?');
 const serialized=JSON.stringify([input,a]);
 assert.doesNotMatch(serialized,/private-diagnostic|recorded|hidden reasoning|secret|trace/i);
 const trace=d.privateTrace();
 assert.equal(trace.length,12);
 assert.equal(trace[0].channel,'private-diagnostic');
 assert.ok(Object.isFrozen(trace[0]));
 assert.notDeepEqual(trace,a);
});
test('timeouts, concurrent calls and generated turn budget cannot trigger retries',async()=>{
 let calls=0,signal;
 const d=createSensoryDialogue({timeoutMs:10,maxGeneratedTurns:1,generate:request=>{
  calls++;signal=request.signal;
  return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({reply:'Too late',evidenceIds:['not-known']})));
 }});
 d.observe({tick:0,vision:[visual]});
 const first=d.reply('See anything?');
 const concurrent=await d.reply('See anything?');assert.equal(concurrent.source,'local-preview');
 assert.equal((await first).source,'local-preview');assert.ok(signal.aborted);
 assert.equal((await d.reply('See anything?')).source,'local-preview');
 assert.equal(calls,1);
});
test('a stuck generator never allows a pile-up of unfinished invocations',async()=>{
 let n=0;
 const d=createSensoryDialogue({timeoutMs:10,generate:()=>{n++;return new Promise(()=>{});}});
 d.observe({tick:0,vision:[visual]});
 assert.equal((await d.reply('What do you see?')).source,'local-preview');
 for(let j=0;j<20;j++)assert.equal((await d.reply('What do you see?')).source,'local-preview');
 assert.equal(n,1);
});
test('bounds, future inputs and secret text fail before reaching the generator',async()=>{
 let calls=0;
 const d=createSensoryDialogue({generate(){calls++;}});
 d.observe({tick:8,vision:[visual]});
 assert.throws(()=>d.observe({tick:7,vision:[visual]}),/ordered/);
 assert.throws(()=>d.observe({tick:9,touch:Array(12).fill(makeSample('right.forearm'))}),/Too many/);
 assert.match((await d.reply('API key sk-proj-this-is-a-test-secret')).text,/can’t use that/);
 assert.equal(calls,0);
});
