import test from 'node:test';
import assert from 'node:assert/strict';
import {newLife,stepLife,requestLifePlan,exportLife,importLife} from './dist/life.mjs';
import {apartment} from './dist/apartment-state.mjs';
function drive(s,kind,target){
 const r=requestLifePlan(s,{kind,target,source:'workspace'});assert.ok(r.ok);
 for(let i=0;i<800&&s.cognition.outcome?.serial!==r.serial;i++)stepLife(s);
 assert.ok(s.cognition.outcome?.success);
}
function fixture(){
 const s=newLife();s.externalPolicy=true;
 Object.assign(apartment(s),{bladder:.86,stress:.68,boredom:.75});return s;
}
test('washroom is a reachable physical interaction, not a value reset at request time',()=>{
 const s=fixture();
 const q=requestLifePlan(s,{kind:'washroom',target:'bathroom',source:'workspace'});
 assert.ok(q.ok);assert.equal(apartment(s).bladder,.86);
 const start=s.body.x;
 for(let i=0;i<800&&s.cognition.outcome?.serial!==q.serial;i++)stepLife(s);
 assert.ok(s.cognition.outcome?.success);assert.notEqual(s.body.x,start);assert.ok(apartment(s).bladder<.12);
});
test('stress eases with sleep without requiring it to vanish in one rest',()=>{
 const s=fixture();drive(s,'washroom','bathroom');const before=apartment(s).stress;
 drive(s,'sleep','bed');assert.ok(apartment(s).stress<before*.60);
});
test('notebook engagement and remaining needs survive a separate apartment save',()=>{
 const s=fixture();drive(s,'sketch','book');assert.ok(apartment(s).boredom<.75);
 const restored=importLife(exportLife(s));assert.equal(restored.apartment.sketches,1);
 assert.deepEqual(restored.apartment,s.apartment);
});
