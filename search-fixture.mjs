import {readFileSync} from 'node:fs';
import {newLife,stepLife} from './dist/life.mjs';
import {tickBrain} from './dist/learned-resident.mjs';
const weights=JSON.parse(readFileSync('dist/checkpoint.json'));
export function run({h=.77,edge=.06,across=.41,shoulder=null,coldStart=null,muteForearm=false,memory=null}={}){
 const s=newLife({id:'test',createdAt:'2026-12-09T00:00:00Z'});
 const t=s.objects.find(o=>o.id==='table'),w=s.objects.find(o=>o.id==='water');
 Object.assign(t,{h});Object.assign(w,{x:t.x+across,y:t.h+.02,z:t.z+t.l/2-edge});
 if(shoulder!==null)s.body.x=shoulder;
 if(coldStart!==null)s.body.z=coldStart;
 s.body.thirst=.85;tickBrain(s,null);s.learnedResident.random=2026;
 if(memory)s.cognition.motorMemory=memory;
 const trace=[];
 for(let i=0;i<345;i++){
  tickBrain(s,weights);stepLife(s,1,{muteForearm,onBodySignals:f=>{
   const a=s.body.handPose;
   const hit=f.contacts.filter(c=>c.activeArm);
   if(a||hit.length)trace.push({tick:s.step,wrist:a?.wrist,elbow:a?.elbow,phase:a?.phase,hit});
  }});
 }
 return {s,trace,hit:trace.flatMap(x=>x.hit).length,adjustment:s.cognition.lastReachAdjustment??null,success:s.cognition.outcome?.success??null};
}
if(process.argv.includes('--scan')){
 let n=0;
 outer:for(const h of [.72,.77,.83,.89,.94,1])for(const edge of [.02,.06,.105,.15,.21,.26,.32])for(const across of [-.50,-.3,0,.28,.41,.56,.66]){
  const arg={h,edge,across},r=run(arg); if(!r.adjustment)continue;
  const control=run({...arg,muteForearm:true});
  if(r.success&&control.success){
   const next=run({...arg,memory:r.s.cognition.motorMemory});
   console.log(JSON.stringify({arg,hit:r.hit,success:r.success,receptor:r.adjustment,control:control.success,next:next.hit,more:next.adjustment,memory:r.s.cognition.motorMemory}));
   if(++n>=15)break outer;
  }
 }
}
