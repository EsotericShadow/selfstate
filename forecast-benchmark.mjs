import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {coupledForecast} from './dist/quantum.mjs';

// State encoding is the existing computational-basis encoding in quantum.mjs:
// bit 0 = contact; bit 1 = overload at that same location/horizon.
// An overload here is a contact exceeding a threshold, not a latent class.
// Data generation and scoring see the true state. Prediction sees only `cue`.
const freeze=Object.freeze;
const REGIMES=freeze(['perfect-coupling','partial-overload']);
const MODELS=freeze(['quantum-coupled','classical-tied','classical-independent','classical-joint']);
const EPSILON=1e-12;
const ROUNDING_TOLERANCE=1e-14;
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const random=(seed)=>{
 let word=seed>>>0;
 return ()=>{word=(Math.imul(word,1664525)+1013904223)>>>0;return word/4294967296;};
};
const independent=(contact,overload)=>[
 (1-contact)*(1-overload),contact*(1-overload),(1-contact)*overload,contact*overload
];
const keyOf=cue=>{
 if(!cue||Object.getPrototypeOf(cue)!==Object.prototype||
  Object.keys(cue).sort().join(',')!=='clearanceBand,motionBand'||
  !['near','clear'].includes(cue.clearanceBand)||!['slow','fast'].includes(cue.motionBand))
   throw TypeError('Only pre-contact clearanceBand and motionBand cues are allowed');
 return cue.clearanceBand+':'+cue.motionBand;
};
function rowIsValid(row){
 if(!row||typeof row.family!=='string'||!row.family.length||!Number.isSafeInteger(row.sensedAt)||
    !Number.isSafeInteger(row.outcomeAt)||row.sensedAt>=row.outcomeAt||
    ![0,1,3].includes(row.outcome))throw TypeError('Requires a forward-time contact/overload outcome');
 keyOf(row.cue);
}
const configInt=(n,lo,hi,label)=>{
 if(!Number.isSafeInteger(n)||n<lo||n>hi)throw RangeError('Invalid '+label);
 return n;
};

export function makeSyntheticSplit({regime='partial-overload',seed=1901,
    trainFamilies=24,testFamilies=20,trialsPerFamily=64}={}){
 if(!REGIMES.includes(regime))throw RangeError('Unknown synthetic regime');
 configInt(seed,0,0xffffffff,'seed');
 configInt(trainFamilies,2,100,'training families');
 configInt(testFamilies,2,100,'test families');
 configInt(trialsPerFamily,8,256,'trials per family');
 const rng=random(seed), partitions=[[],[]];
 for(let g=0;g<trainFamilies+testFamilies;g++){
  // Hold out whole scenario families, not correlated attempts. The family
  // offset affects truth but is never supplied as a forecast feature.
  const family='scenario-'+g;
  const shared=(rng()-.5)*.26;
  const rollout=partitions[Number(g>=trainFamilies)];
  for(let j=0;j<trialsPerFamily;j++){
   // Balanced cue strata are decided before any outcomes are generated.
   const near=j%2===0,fast=j%4<2;
   const cue=freeze({clearanceBand:near?'near':'clear',motionBand:fast?'fast':'slow'});
   const contact=rng()<clamp((near?.62:.22)+(fast?.07:-.05)+shared,.035,.965);
   const thresholdCrossing=rng()<
    (regime==='perfect-coupling'?1:clamp((fast?.53:.16)+(near?.08:0)+shared*.28,.015,.985));
   const overload=contact&&thresholdCrossing;
   const sensedAt=g*trialsPerFamily*3+j*3;
   rollout.push(freeze({family,sensedAt,outcomeAt:sensedAt+2,cue,outcome:Number(contact)+2*Number(overload)}));
  }
 }
 return freeze({train:freeze(partitions[0]),test:freeze(partitions[1])});
}

export function fitForecasts(rows){
 if(!Array.isArray(rows)||!rows.length)throw TypeError('Training rows are required');
 const buckets=new Map(),all=[0,0,0,0];
 for(const row of rows){
  rowIsValid(row);
  const key=keyOf(row.cue),b=buckets.get(key)??[0,0,0,0];
  b[row.outcome]++;all[row.outcome]++;
  buckets.set(key,b);
 }
 return cue=>{
  const f=buckets.get(keyOf(cue))??all;
  const n=f.reduce((a,b)=>a+b,0);
  // Shared marginal training; both quantum and tied classical control take
  // the exact same smoothed estimate, so architecture is the only change.
  const p=(f[1]+f[3]+1)/(n+2),q=(f[2]+f[3]+1)/(n+2);
  return freeze({
   'quantum-coupled':coupledForecast(p).probabilities,
   'classical-tied':freeze([1-p,0,0,p]),
   'classical-independent':freeze(independent(p,q)),
   // Weak four-state Dirichlet prior. This baseline is not given the
   // simulator constraint or any truth at test time.
   'classical-joint':freeze(f.map(c=>(c+1)/(n+4))),
  });
 };
}
export function scoreForecast(p,state){
 if(!Array.isArray(p)||p.length!==4||p.some(x=>!Number.isFinite(x)||x<0||x>1+1e-14)||
   Math.abs(p.reduce((a,b)=>a+b,0)-1)>1e-12||![0,1,3].includes(state))throw TypeError('Invalid forecast');
 return {brier:p.reduce((s,v,i)=>s+(v-Number(i===state))**2,0),
   logLoss:-Math.log(clamp(p[state],EPSILON,1)),zeroSupport:Number(p[state]===0)};
}
function pairedInterval(differences,iterations,seed){
 const rng=random(seed),sample=[],n=differences.length;
 for(let j=0;j<iterations;j++){
  let total=0;
  for(let i=0;i<n;i++)total+=differences[Math.floor(rng()*n)];
  sample.push(total/n);
 }
 sample.sort((a,b)=>a-b);
 return [sample[Math.floor(.025*(iterations-1))],sample[Math.floor(.975*(iterations-1))]];
}
const empty=()=>({brier:0,logLoss:0,zeroSupport:0});
export function evaluateSplit({train,test},{bootstrap=1200,bootstrapSeed=24198}={}){
 configInt(bootstrap,100,5000,'bootstrap iterations');
 configInt(bootstrapSeed,0,0xffffffff,'bootstrap seed');
 if(!Array.isArray(train)||!Array.isArray(test)||!test.length)throw TypeError('Training and held-out rows are required');
 const fitted=fitForecasts(train), trainFamilies=new Set(train.map(x=>x.family)), scores=new Map();
 const classes=[0,0,0,0];
 let maxEquivalentDifference=0;
 for(const row of test){
  rowIsValid(row);
  if(trainFamilies.has(row.family))throw Error('Group leakage: scenario family appears in train and test');
  let group=scores.get(row.family);
  if(!group){
   group={count:0,models:Object.fromEntries(MODELS.map(m=>[m,empty()]))};
   scores.set(row.family,group);
  }
  // Retain the identical pre-cue prediction/outcome pairing across every model.
  const forecast=fitted(row.cue);
  group.count++;
  classes[row.outcome]++;
  for(const m of MODELS){
   const loss=scoreForecast(forecast[m],row.outcome);
   for(const k of Object.keys(loss))group.models[m][k]+=loss[k];
  }
  for(let i=0;i<4;i++)maxEquivalentDifference=Math.max(maxEquivalentDifference,
    Math.abs(forecast['quantum-coupled'][i]-forecast['classical-tied'][i]));
 }
 if(scores.size<2)throw Error('Uncertainty requires multiple held-out scenario families');
 const groups=[...scores.values()], means=Object.fromEntries(MODELS.map(m=>[m,empty()]));
 for(const g of groups)for(const m of MODELS){
  for(const k of ['brier','logLoss'])means[m][k]+=(g.models[m][k]/g.count)/groups.length;
  means[m].zeroSupport+=g.models[m].zeroSupport;
 }
 // Paired, equally weighted family means. Intervals quantify variation
 // across this synthetic generator only; they are not a biological claim.
 const pairedDeltas=Object.fromEntries(MODELS.slice(1).map(m=>{
  const keys=['brier','logLoss'];
  return [m,Object.fromEntries(keys.map((k,i)=>{
   const diffs=groups.map(g=>{
    const delta=(g.models['quantum-coupled'][k]-g.models[m][k])/g.count;
    return Math.abs(delta)<ROUNDING_TOLERANCE?0:delta;
   });
   return [k,{mean:diffs.reduce((a,b)=>a+b,0)/groups.length,ci95:pairedInterval(diffs,bootstrap,bootstrapSeed+i)}];
  }))];
 }));
 return {trainRows:train.length,testRows:test.length,trainFamilies:trainFamilies.size,testFamilies:scores.size,
   heldOutStates:classes,means,pairedQuantumMinusClassical:pairedDeltas,maxEquivalentDifference};
}

export function runBenchmark(){
 return {
  scope:'Seeded synthetic/offline only; not a Room 01 simulator measurement or a control policy comparison.',
  outcome:'Current reach: contact by the end of the horizon, and overload conditional on contact.',
  input:'Only pre-contact clearance and motion cue bands.',
  split:'Whole scenario families held out. Equal-weight family means; paired family-bootstrap 95% intervals.',
  scoring:'Lower summed multiclass Brier and natural-log loss is better. Log loss floors probability at 1e-12; zero-support counts are reported separately. Paired loss differences below 1e-14 are treated as numerical noise.',
  experiments:Object.fromEntries(REGIMES.map(regime=>[regime,evaluateSplit(makeSyntheticSplit({regime}))])),
 };
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 console.log(JSON.stringify(runBenchmark(),null,2));
