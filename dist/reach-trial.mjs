import {newLife,stepLife} from './life.mjs';
import {estimateBody, readMotorIntent} from './room-senses.mjs';
import {tickBrain} from './learned-resident.mjs';
export function beginReachTrial(weights,{muteForearm=false,memory=null}={}){
 const s=newLife({id:'Room01-reach-lab',createdAt:'2026-12-09T00:00:00Z'});
 const t=s.objects.find(o=>o.id==='table'),w=s.objects.find(o=>o.id==='water');
 t.h=.72;Object.assign(w,{x:t.x+.66,y:t.h+.02,z:t.z+t.l/2-.32});
 s.body.thirst=.85;tickBrain(s,null);s.learnedResident.random=2026;
 if(memory)s.cognition.motorMemory=structuredClone(memory);
 let frame=null,peaks=0;
 return Object.freeze({
  step(){
   if(s.step>=340)return this.read();
   tickBrain(s,weights);stepLife(s,1,{muteForearm,onBodySignals:x=>{
    frame={...x,estimate:estimateBody(x.self,readMotorIntent(x.motorIntent),x.tick)};
    if(x.contacts.some(r=>r.activeArm))peaks++;
   }});
   return this.read();
  },
  read(){
   return {tick:s.step,body:s.body,table:t,water:w,forearm:frame?.contacts?.filter(r=>r.activeArm)??[],
    estimate:frame?.estimate??null,adjustment:s.cognition.lastReachAdjustment??null,memory:s.cognition.motorMemory??null,
    madeContact:peaks,result:s.cognition.outcome?.success??null, done:s.step>=340};
  }
 });
}
