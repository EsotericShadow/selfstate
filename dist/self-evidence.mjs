// A motor intention is a hypothesis, not an observation of its effects.
const decay=.952, initialSpeed=.068, threshold=.12;
export function newRollHypothesis(origin,heading,at,maxClear){
 return {origin:{x:origin.x,z:origin.z},heading,at,
  horizon:Math.min(24,Math.floor(maxClear/initialSpeed)),samples:0,verdict:'unverified',lastAt:at};
}
export function observeOwnRoll(h,e){
 if(!h||!e||!Number.isFinite(e.x)||!Number.isFinite(e.z)||!Number.isInteger(e.at)||e.at<=h.lastAt||
   e.at-h.at>h.horizon||h.verdict==='contradicted')return null;
 const n=e.at-h.at,t=initialSpeed*(1-decay**n)/(1-decay),c=Math.cos(h.heading),s=Math.sin(h.heading);
 const expected={x:h.origin.x+c*t,z:h.origin.z+s*t};
 const error=Math.hypot(e.x-expected.x,e.z-expected.z);
 const noActionError=Math.hypot(e.x-h.origin.x,e.z-h.origin.z);
 h.lastAt=e.at;
 // Require that moving and doing nothing predict measurably different observations.
 if(t<.13)return null;
 const match=error<=threshold&&noActionError>=threshold;
 const sample={at:e.at,expected,observed:{x:e.x,z:e.z},error,noActionError};
 if(!match){h.verdict='contradicted';return sample;}
 h.samples++;if(h.samples>=2)h.verdict='supported';
 return sample;
}
export function rollLesson(h,at){
 if(!h)return null;
 return {kind:'roll',at,verdict:h.verdict,samples:h.samples};
}
