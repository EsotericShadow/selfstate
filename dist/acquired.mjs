// Content-independent estimate of optional affordance consequences. No commands,
// activity labels, observed-world privileged inputs, reward for visitors' requests,
// or instantiation of needs. Kind is an opaque stable affordance ID.
const keys=['comfort','competence','information','agency'];
const allowedId=/^[a-z][a-z0-9.:_-]{0,63}$/;
const bounded=(x,min,max)=>Math.max(min,Math.min(max,x));
const clone=o=>JSON.parse(JSON.stringify(o));
export const emptyPreference=()=>({schema:1,beliefs:{},evidence:[],episode:0,tick:0});
function row(v){return keys.map(k=>typeof v?.[k]==='number'&&Number.isFinite(v[k])?bounded(v[k],-1,1):0);}
export function learnConsequence(state,outcome){
 if(state?.schema!==1||!allowedId.test(outcome?.affordance??'')||
    !Number.isSafeInteger(outcome.tick)||outcome.tick<state.tick||
    !Number.isSafeInteger(outcome.episode)||outcome.episode<state.episode||
    !['direct-body','direct-world'].includes(outcome.provenance)||
    !outcome.evidenceId||state.evidence.includes(outcome.evidenceId))return false;
 const id=outcome.affordance;
 if(!Object.hasOwn(state.beliefs,id)&&Object.keys(state.beliefs).length>=64)return false;
 const old=Object.hasOwn(state.beliefs,id)?state.beliefs[id]:{mean:row(null),error:row(null),trials:0,episodes:0,lastEpisode:-1,cost:0};
 const observed=row(outcome.delta),step=.28;
 old.mean=old.mean.map((x,i)=>x+step*(observed[i]-x));
 old.error=old.error.map((v,i)=>(1-step)*v+step*(observed[i]-old.mean[i])**2);
 const cost=Number.isFinite(outcome.cost)?bounded(outcome.cost,0,1):0;
 old.cost+=step*(cost-old.cost);
 old.trials++;
 if(outcome.episode>old.lastEpisode){old.lastEpisode=outcome.episode;old.episodes++;}
 state.beliefs[id]=old;state.episode=outcome.episode;state.tick=outcome.tick;
 state.evidence.push(outcome.evidenceId);state.evidence=state.evidence.slice(-48);return true;
}
export function scoreOptional(state,knownAvailable,traits){
 const weights=row(traits).map(x=>Math.max(x,0));
 return [...new Set(knownAvailable)].filter(id=>allowedId.test(id)).map(id=>{
  const b=Object.hasOwn(state.beliefs,id)?state.beliefs[id]:null;
  if(!b)return {id,value:null,confidence:0,status:'unknown'};
  const value=b.mean.reduce((n,x,i)=>n+x*weights[i],0)-b.cost;
  const noise=Math.sqrt(b.error.reduce((n,x,i)=>n+x*weights[i]**2,0));
  return {id,value,confidence:bounded((b.episodes/4)*(1-noise),0,1),
   status:b.episodes>=2&&value>0?'acquired':'provisional'};
 }).sort((a,b)=>(b.value??-Infinity)-(a.value??-Infinity));
}
export function restorePreference(s){return s?.schema===1?clone(s):emptyPreference();}
