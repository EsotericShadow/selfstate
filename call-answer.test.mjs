import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newLife,stepLife,interveneLife,requestLifePlan} from './dist/life.mjs';
import {tickBrain} from './dist/learned-resident.mjs';
const weights=JSON.parse(readFileSync(new URL('./dist/checkpoint.json',import.meta.url)));
// Same order as the browser frame loop: controller first, then one simulation step.
function run(s,steps,until){for(let i=0;i<steps;i++){tickBrain(s,weights);stepLife(s,1);if(until?.(s))return i+1;}return null;}

test('with the trained controller in charge, he walks over and answers a ringing computer',()=>{
 const s=newLife();
 run(s,600);
 assert.ok(interveneLife(s,'ring'));
 const took=run(s,1800,x=>x.call.phase==='answered');
 assert.ok(took!==null,'call was not answered before the ring timed out; last action '+s.action.kind+'/'+s.action.phase);
 assert.equal(s.call.phase,'answered');
});

test('the trained controller keeps choosing ordinary actions after the call',()=>{
 const s=newLife();
 run(s,200);interveneLife(s,'ring');
 run(s,1800,x=>x.call.phase==='answered');
 const before=s.learnedResident?.count??0;
 run(s,2400);
 assert.ok((s.learnedResident?.count??0)>before,'controller made no further choices');
});

test('he finishes a hands-on interaction before going to the ring',()=>{
 const s=newLife();s.externalPolicy=true;
 const r=requestLifePlan(s,{kind:'drink',target:'water',source:'workspace'});assert.ok(r.ok);
 for(let i=0;i<900&&s.action.phase!=='interact';i++)stepLife(s,1);
 assert.equal(s.action.phase,'interact');
 interveneLife(s,'ring');
 for(let i=0;i<30;i++)stepLife(s,1);
 assert.notEqual(s.action.kind,'answer');
});

test('he does not get up from sleep to answer',()=>{
 const s=newLife();s.externalPolicy=true;
 const r=requestLifePlan(s,{kind:'sleep',target:'bed',source:'workspace'});assert.ok(r.ok);
 for(let i=0;i<1500&&s.body.pose!=='sleep';i++)stepLife(s,1);
 assert.equal(s.body.pose,'sleep');
 interveneLife(s,'ring');
 for(let i=0;i<120;i++)stepLife(s,1);
 assert.notEqual(s.action.kind,'answer');
});
