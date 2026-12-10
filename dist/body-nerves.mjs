// Contact transduction from collision geometry. Packets don't identify the collider.
const sat=x=>Math.max(0,Math.min(1,x));
const d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const v=(x,y,z)=>({x,y,z});
export function penetration(p,r,b){
 const cx=(b.min.x+b.max.x)/2,cz=(b.min.z+b.max.z)/2,c=Math.cos(b.yaw??0),s=Math.sin(b.yaw??0);
 const q={x:cx+c*(p.x-cx)+s*(p.z-cz),y:p.y,z:cz-s*(p.x-cx)+c*(p.z-cz)};
 const closest=v(...['x','y','z'].map(k=>Math.max(b.min[k],Math.min(b.max[k],q[k]))));
 const len=d(q,closest);
 let depth=r-len,n;
 if(len>1e-8)n=v((q.x-closest.x)/len,(q.y-closest.y)/len,(q.z-closest.z)/len);
 else{
  const options=['x','y','z'].flatMap(k=>[[q[k]-b.min[k],k,-1],[b.max[k]-q[k],k,1]]);
  options.sort((a,b)=>a[0]-b[0]);const [gap,key,sign]=options[0];
  depth+=gap;n=v(0,0,0);n[key]=sign;
 }
 if(depth<=0)return null;
 return {depth,normal:v(n.x*c-n.z*s,n.y,n.x*s+n.z*c)};
}
// His felt body is his visible body: a touch body built from resident.glb (see body-touch.mjs) is
// registered once it has loaded. Until then he feels nothing, rather than an invented stand-in body.
let touchBody=null;
export function useTouchBody(body){touchBody=body??null;}
export function currentTouchBody(){return touchBody;}
export function limbSignals(world,{skipForearm=false}={}){
 return touchBody?touchBody.sense(world,{skipForearm}):Object.freeze([]);
}
// Strong non-hand contact may update a reach bias. No reads of objects, scene
// identities, raw positions, action target, privileged planner or speech.
export function defensiveReach(memory,signals,side,context,scale=1){
 const cue=signals.find(x=>x.kind==='touch'&&x.receptor.startsWith(side+'.forearm.')&&x.pressure>=.30);
 if(!cue||scale===0)return null;
 const from=memory[context]?.lift??0;
 return Object.freeze({receptor:cue.receptor,at:cue.tick,
  lift:Math.max(.066,Math.min(.12,from+.039+cue.pressure*.048))});
}
export function internalSignals(body){
 const a=body.handPose;
 return Object.freeze({breath:sat(body.breath??0),fatigue:sat(body.fatigue??0),thirst:sat(body.thirst??0),hunger:sat(body.hunger??0),
  limb:a?.ok?Object.freeze({side:a.side,extension:sat(a.reach/.57),flexion:sat(a.elbowBend/Math.PI)}):null,
  neck:Object.freeze({turn:Number.isFinite(body.headYaw)?Math.max(-1,Math.min(1,body.headYaw/1.24)):null,
    tilt:Number.isFinite(body.headPitch)?Math.max(-1,Math.min(1,body.headPitch/1.05)):null})});
}
export function validateReachMemory(input){
 const out={};
 for(const key of ['left:stand','right:stand','left:lean','right:lean','left:crouch','right:crouch','left:kneel','right:kneel']){
  const v=input?.[key];if(v&&Number.isFinite(v.lift)&&v.lift>=.02&&v.lift<=.12&&Number.isSafeInteger(v.count)&&v.count>0&&v.count<=65535)out[key]={lift:v.lift,count:v.count};
 }
 return out;
}
