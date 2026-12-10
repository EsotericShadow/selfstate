import test from 'node:test';
import assert from 'node:assert/strict';
import {createSubconscious,SUB_STEP} from './dist/subconscious.mjs';
import {newLife,stepLife,interveneLife} from './dist/life.mjs';

function run(s,sub,steps){const out=[];for(let i=0;i<steps;i++){stepLife(s,1);const f=sub.tick(s);if(f)out.push(f);}return out;}

test('one beat every 0.1 s of simulation time (6 steps at 60 Hz)',()=>{
 assert.equal(SUB_STEP,6);
 const s=newLife(),sub=createSubconscious();
 sub.tick(s);
 const beats=run(s,sub,600);
 assert.ok(beats.length>=99&&beats.length<=101,'expected about 100 beats in 10 s, got '+beats.length);
});

test('fragments are short plain words with no numbers',()=>{
 const s=newLife(),sub=createSubconscious();
 const beats=run(s,sub,1200);
 for(const f of beats){assert.ok(f.text.length<=64,f.text);assert.ok(!/\d/.test(f.text),f.text);}
});

test('attention moves: several different concerns appear within a minute',()=>{
 const s=newLife();s.body.thirst=.8;s.body.hunger=.6;s.apartment={...(s.apartment??{}),boredom:.7};
 const sub=createSubconscious();
 const keys=new Set(run(s,sub,3600).map(f=>f.key));
 assert.ok(keys.size>=3,'only '+[...keys].join(', '));
});

test('a ringing computer takes over attention',()=>{
 const s=newLife(),sub=createSubconscious();
 run(s,sub,60);interveneLife(s,'ring');
 const beats=run(s,sub,60);
 assert.ok(beats.filter(f=>f.key==='call:ring').length>=4);
});

test('the train persists: state survives a save and restore',()=>{
 const s=newLife(),sub=createSubconscious();
 run(s,sub,300);
 const saved=JSON.parse(JSON.stringify(sub.state()));
 const again=createSubconscious(saved);
 assert.deepEqual(again.recent(5),sub.recent(5));
 assert.ok(run(s,again,60).length>=9);
});

test('the same run produces the same train',()=>{
 const a=newLife({id:'same',createdAt:'2026-12-09T00:00:00Z'}),b=newLife({id:'same',createdAt:'2026-12-09T00:00:00Z'});
 const x=run(a,createSubconscious(),600).map(f=>f.text),y=run(b,createSubconscious(),600).map(f=>f.text);
 assert.deepEqual(x,y);
});

test('he perceives only reduced sensory frames',()=>{
 const s=newLife(),sub=createSubconscious();
 sub.perceive({tick:s.step,vision:[{channel:3,xyz:[-.6,0,1.2],confidence:.9,precision:.1}],hear:[{bearing:'left',level:.8,confidence:.9}]});
 const texts=run(s,sub,120).map(f=>f.text);
 assert.ok(texts.some(t=>/something to my left/.test(t)),texts.join(' | '));
 assert.ok(texts.some(t=>/loud sound to my left/.test(t)),texts.join(' | '));
});
