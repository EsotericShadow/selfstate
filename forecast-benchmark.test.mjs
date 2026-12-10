import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSyntheticSplit,fitForecasts,evaluateSplit,runBenchmark,scoreForecast} from './forecast-benchmark.mjs';
import {coupledForecast} from './dist/quantum.mjs';

test('fixed generator is reproducible and whole groups are held out',()=>{
 const opts={seed:99,trainFamilies:4,testFamilies:3,trialsPerFamily:16};
 const a=makeSyntheticSplit(opts), b=makeSyntheticSplit(opts);
 assert.deepEqual(a,b);
 const groups=new Set(a.train.map(x=>x.family));
 assert.ok(a.test.every(x=>!groups.has(x.family)));
 assert.ok([...a.train,...a.test].every(x=>x.sensedAt<x.outcomeAt&&x.outcome!==2));
 assert.notDeepEqual(a,makeSyntheticSplit({...opts,seed:200}));
 assert.throws(()=>evaluateSplit({train:a.train,test:[...a.test,a.train[0]]}),/Group leakage/);
});
test('prediction rejects a post-cue feature or truth fields; scoring cannot alter its pre-cue estimate',()=>{
 const {train,test:heldOut}=makeSyntheticSplit();
 const f=fitForecasts(train), row=heldOut[0];
 assert.throws(()=>f({...row.cue,outcome:row.outcome}),/pre-contact/);
 assert.throws(()=>fitForecasts([{...train[0],sensedAt:train[0].outcomeAt}]),/forward-time/);
 const before=f(row.cue);
 for(const state of [0,1,3])scoreForecast(before['classical-joint'],state);
 assert.deepEqual(f(row.cue),before);
});
test('coupling is exactly a tied Bernoulli, and relative phase cannot change these readout probabilities',()=>{
 for(let i=0;i<=100;i++){
  const p=i/100, expected=[1-p,0,0,p];
  for(const relativePhase of [0,.13,Math.PI/3,-Math.PI,22]){
   const forecast=coupledForecast(p,{relativePhase});
   assert.ok(forecast.probabilities.every((x,j)=>Math.abs(x-expected[j])<1e-14));
  }
 }
});
test('partial-overload comparison exposes quantum missed support and joint baseline advantage',()=>{
 const {experiments}=runBenchmark(), r=experiments['partial-overload'];
 assert.equal(r.heldOutStates[1],332);
 assert.equal(r.means['quantum-coupled'].zeroSupport,332);
 assert.equal(r.means['classical-joint'].zeroSupport,0);
 assert.ok(r.means['classical-joint'].brier<r.means['classical-independent'].brier);
 assert.ok(r.pairedQuantumMinusClassical['classical-joint'].brier.ci95[0]>0);
 assert.ok(r.pairedQuantumMinusClassical['classical-joint'].logLoss.ci95[0]>0);
 assert.deepEqual(r.pairedQuantumMinusClassical['classical-tied'].brier.ci95,[0,0]);
 assert.ok(r.maxEquivalentDifference<1e-14);
});
test('perfect-coupling positive control does not imply an advantage over equivalent classical structure',()=>{
 const r=runBenchmark().experiments['perfect-coupling'];
 assert.equal(r.means['quantum-coupled'].zeroSupport,0);
 assert.ok(r.means['quantum-coupled'].brier<r.means['classical-independent'].brier);
 assert.deepEqual(r.pairedQuantumMinusClassical['classical-tied'].logLoss.ci95,[0,0]);
});
