/**
 * Room 01 embodiment geometry. All lengths are metres; all angles are radians.
 * Nominal rig approximations, not population-percentile measurements.
 * See NASA OCHMO-HB-004 Rev A on posture, eye-height and functional reach.
 */
export const ANATOMY=Object.freeze({
 height:1.82,eyeSeparation:.064,eyeForward:.087,
 // Arm and shoulder measured from his body (resident.glb: upperarm01 > lowerarm01 > wrist joints).
 shoulderWidth:.39774,upperArm:.26458,forearm:.26868,wristToGrip:.084,
 fingerOpening:.115,thumbSpan:.116,gripDepth:.122,
 headYawLimit:1.24,headPitchLimit:1.05,horizontalView:1.04,verticalView:.84,
});
const postureTable={
 stand:{eye:1.69,shoulder:1.45659,lean:0,shoulderForward:.02021},
 sit:{eye:.777,shoulder:.582,lean:.015},
 sleep:{eye:.19,shoulder:.155,lean:0},
 lean:{eye:1.36,shoulder:1.20,lean:.16},
 crouch:{eye:.866,shoulder:.657,lean:.14},
 kneel:{eye:.668,shoulder:.505,lean:.125},
};
// Where his shoulder joints sit for a posture, in his own frame (height above the floor, distance forward).
export function postureShoulder(posture){
 const p=postureTable[posture]??postureTable.stand;
 return Object.freeze({y:p.shoulder,forward:p.shoulderForward??p.lean});
}
// Where his eyes sit for a posture (looking level, head straight), in his own frame.
export function postureEye(posture){
 const p=postureTable[posture]??postureTable.stand;
 return Object.freeze({y:p.eye,forward:p.lean+ANATOMY.eyeForward});
}
const HOLD_EPS=1e-7;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const finite=(x,d)=>Number.isFinite(x)?x:d;
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mul=(a,k)=>({x:a.x*k,y:a.y*k,z:a.z*k});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const len=a=>Math.hypot(a.x,a.y,a.z);
const unit=(a,f={x:1,y:0,z:0})=>len(a)>HOLD_EPS?mul(a,1/len(a)):f;
const horiz=yaw=>({x:Math.cos(yaw),y:0,z:Math.sin(yaw)});
const right=yaw=>({x:-Math.sin(yaw),y:0,z:Math.cos(yaw)});
const lookDir=(yaw,pitch)=>({x:Math.cos(yaw)*Math.cos(pitch),y:Math.sin(pitch),z:Math.sin(yaw)*Math.cos(pitch)});
const deltaAngle=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const currentPosture=b=>(b.pose==='sit'||b.pose==='sleep')?b.pose:(postureTable[b.stance]?b.stance:'stand');
const bodyBase=b=>({x:finite(b.x,0),y:finite(b.y,0),z:finite(b.z,0)});
export function gazeTarget(body,target){
 const origin=bodyBase(body),yaw=finite(body.yaw,0);
 const post=postureTable[currentPosture(body)];
 const near=add(origin,mul(horiz(yaw),post.lean+ANATOMY.eyeForward));
 return {
  headYaw:clamp(deltaAngle(Math.atan2(target.z-near.z,target.x-near.x),yaw),-ANATOMY.headYawLimit,ANATOMY.headYawLimit),
  headPitch:clamp(Math.atan2(target.y-(origin.y+post.eye),Math.hypot(target.x-near.x,target.z-near.z)),-ANATOMY.headPitchLimit,ANATOMY.headPitchLimit),
 };
}
export function eyePose(body){
 const y0=finite(body.yaw,0),yaw=y0+clamp(finite(body.headYaw,0),-ANATOMY.headYawLimit,ANATOMY.headYawLimit);
 const pitch=clamp(finite(body.headPitch,-.14),-ANATOMY.headPitchLimit,ANATOMY.headPitchLimit);
 const post=postureTable[currentPosture(body)],base=bodyBase(body);
 const center=add(add(add(base,{x:0,y:post.eye,z:0}),mul(horiz(y0),post.lean)),mul(horiz(yaw),ANATOMY.eyeForward));
 const half=mul(right(yaw),ANATOMY.eyeSeparation/2);
 return {left:sub(center,half),right:add(center,half),center,yaw,pitch,direction:lookDir(yaw,pitch),posture:currentPosture(body)};
}
function box(id,x,y,z,w,h,l,part='body'){
 return {id,part,min:{x:x-w/2,y,z:z-l/2},max:{x:x+w/2,y:y+h,z:z+l/2}};
}
export function sceneGeometry(objects){
 const all=[];
 for(const o of objects){
  if(!o||o.visible===false||o.available===false||o.held)continue;
  const {x,z,id,kind,w,l,h}=o,y=o.y??0;
  if(![x,y,z,w,l,h].every(Number.isFinite))continue;
  const add=(x0,y0,z0,w0,h0,l0,part)=>all.push(box(id,x0,y0,z0,w0,h0,l0,part));
  if(kind==='table'){
   const theta=o.yaw??0,c=Math.cos(theta),s=Math.sin(theta);
   const piece=(dx,yy,dz,w0,h0,l0,part)=>{
    add(x+dx*c-dz*s,yy,z+dx*s+dz*c,w0,h0,l0,part);
    if(theta)all.at(-1).yaw=theta;
   };
   piece(0,h-.095,0,w,.115,l,'tabletop');
   for(const a of [-1,1])for(const b of [-1,1])piece(a*(w/2-.12),0,b*(l/2-.12),.12,h-.085,.12,'leg');
  }else if(kind==='chair'){
   add(x,.43,z,.51,.12,.51,'seat');
   for(const a of [-1,1])for(const b of [-1,1])add(x+a*.19,0,z+b*.19,.071,.45,.070,'leg');
   for(const a of [-1,1])add(x+a*.21,.47,z+.22,.065,.57,.06,'back post');
   add(x,.76,z+.22,.51,.24,.077,'backrest');
  }else if(kind==='bed'){
   add(x,.13,z,w,.42,l,'frame and bedding');add(x,.19,z-l*.50,w,.56,.09,'headboard');
  }else if(kind==='cabinet'&&o.open){
   const side=.062,back=.053;
   add(x-w/2+side/2,0,z,side,h,l,'left frame');
   add(x+w/2-side/2,0,z,side,h,l,'right frame');
   add(x,.01,z-l/2+back/2,w,h,back,'back');
   for(const s of [.06,.77,1.48])add(x,s,z,w,.065,l,'shelf');
   for(const side of [-1,1])add(x+side*(w*.24+.30),.08,z+l/2+.033,w*.43,h-.12,.048,'open door');
  }else if(kind==='lamp'){
   add(x,0,z,.46,.097,.37,'pedestal');add(x,.096,z,.056,1.24,.056,'pole');add(x,1.24,z,.29,.145,.29,'shade');
  }else if(kind==='mirror'){
   add(x,.05,z,.67,1.54,.105,'mirror');
  }else if(kind==='door'&&o.open){
   add(x+w*.42,0,z+l*.42,.09,h,l*.9,'open door');
  }else add(x,y,z,w,h,l,o.kind==='cabinet'?'closed cabinet':'body');
 }
 return all;
}
/** Exact segment vs axis-aligned box. Returns first positive intersection or null. */
export function segmentBox(from,to,obstruction,inflate=0){
 if(obstruction.yaw){
  const x=(obstruction.min.x+obstruction.max.x)/2,z=(obstruction.min.z+obstruction.max.z)/2;
  const c=Math.cos(obstruction.yaw),s=Math.sin(obstruction.yaw);
  const local=p=>({x:x+(p.x-x)*c+(p.z-z)*s,y:p.y,z:z-(p.x-x)*s+(p.z-z)*c});
  from=local(from);to=local(to);
 }
 let enter=0,exit=1;
 for(const key of ['x','y','z']){
  const origin=from[key],delta=to[key]-origin;
  const lo=obstruction.min[key]-inflate,hi=obstruction.max[key]+inflate;
  if(Math.abs(delta)<HOLD_EPS){if(origin<lo||origin>hi)return null;continue;}
  const a=(lo-origin)/delta,b=(hi-origin)/delta;
  enter=Math.max(enter,Math.min(a,b));exit=Math.min(exit,Math.max(a,b));
  if(enter>exit)return null;
 }
 return exit>HOLD_EPS&&enter<1-HOLD_EPS?enter:null;
}
function firstBlock(from,to,geometry,skip,inflate=0){
 let hit=null;
 for(const ob of geometry){
  if(ob.id===skip)continue;
  const u=segmentBox(from,to,ob,inflate);
  if(u!==null&&(!hit||u<hit.u))hit={id:ob.id,part:ob.part,u};
 }
 return hit;
}
export function clearArmToWrist(arm,geometry,skip){
 return !firstBlock(arm.shoulder,arm.elbow,geometry,skip,.021)&&
  !firstBlock(arm.elbow,arm.wrist,geometry,skip,.016);
}
const midpoint=o=>({x:o.x,y:(o.y??0)+o.h*.54,z:o.z});
export function visibleFromEyes(body,o,objects,lamp=true,geometry=sceneGeometry(objects),eyes=eyePose(body)){
 if(!o||!o.available||o.visible===false||o.held)return {visible:false,left:false,right:false,hits:[],eyes};
 const top=midpoint(o),targets=[top,{...top,y:(o.y??0)+o.h*.80},{...top,y:(o.y??0)+o.h*.25}],
 stability=clamp(finite(body.visualStability,1),0,1),maxRange=(lamp?5.1:2.15)*(.77+.23*stability),fovGain=.84+.16*stability,hits=[];
 const scan=(id)=>{
  const origin=eyes[id];
  for(const target of targets){
   const p=sub(target,origin), horizontal=Math.hypot(p.x,p.z);
   if(len(p)>maxRange||Math.abs(deltaAngle(Math.atan2(p.z,p.x),eyes.yaw))>ANATOMY.horizontalView*fovGain||
    Math.abs(Math.atan2(p.y,horizontal)-eyes.pitch)>ANATOMY.verticalView*fovGain)continue;
   const obstruction=firstBlock(origin,target,geometry,o.id);
   if(!obstruction){hits.push({side:id,object:o.id,target,range:len(p)});return true;}
  }
  return false;
 };
 const left=scan('left'),right=scan('right');
 return {visible:left||right,left,right,hits,eyes};
}
export const defaultGrip=()=>({
 left:{thumb:true,digits:4,opening:ANATOMY.fingerOpening,thumbSpan:ANATOMY.thumbSpan},
 right:{thumb:true,digits:4,opening:ANATOMY.fingerOpening,thumbSpan:ANATOMY.thumbSpan},
});
function reachFor(body,target,side,posture,poleMode='natural'){
 const a=ANATOMY,sign=side==='left'?-1:1,yaw=finite(body.yaw,0),anchor=bodyBase(body),post=postureTable[posture];
 const f=horiz(yaw),out=mul(right(yaw),sign);
 const shoulder=add(add(add(anchor,{x:0,y:post.shoulder,z:0}),mul(f,post.shoulderForward??post.lean)),mul(out,a.shoulderWidth/2));
 const ray=sub(target,shoulder), along=unit(ray),wrist=sub(target,mul(along,a.wristToGrip)),line=sub(wrist,shoulder);
 const reach=len(line),u=a.upperArm,v=a.forearm,sum=u+v-.012,minimum=Math.abs(u-v)+.095;
 if(dot(sub(target,anchor),f)<-.10||reach>sum||reach<minimum)return {ok:false,reason:'arm-range',side,posture,reach,min:minimum,max:sum,shoulder};
 const axial=(u*u-v*v+reach*reach)/(2*reach);
 const bendAmt=Math.sqrt(Math.max(0,u*u-axial*axial));
 const axis=unit(line),pole=add(mul(out,poleMode==='wide'?1.4:.8),{x:0,y:poleMode==='over'?.9:poleMode==='wide'?.1:-.57,z:0});
 const natural=unit(sub(pole,mul(axis,dot(pole,axis))),out);
 const elbow=add(add(shoulder,mul(axis,axial)),mul(natural,bendAmt));
 return {ok:true,side,posture,shoulder,elbow,wrist,reach,target,elbowBend:Math.PI-Math.acos(clamp((u*u+v*v-reach*reach)/(2*u*v),-1,1))};
}
export function solveReach(body,target,options={}){
 const side=options.side==='left'?'left':'right';
 const post=postureTable[options.posture]?options.posture:currentPosture(body);
 const mode=currentPosture(body);
 if((mode==='sit'||mode==='sleep')&&post!==mode)return {ok:false,reason:'fixed-posture',side,posture:mode};
 return reachFor(body,target,side,post,options.elbow);
}
function gripAt(body,o,side,posture,geometry,elbow){
 const profile=body.grip?.[side]??defaultGrip()[side];
 const diameter=Math.max(o.w,o.l);
 if(profile.thumb===false)return {ok:false,reason:'thumb-opposition',side,posture};
 if(finite(profile.digits,4)<2)return {ok:false,reason:'too-few-digits',side,posture};
 if(!Number.isFinite(diameter)||diameter>Math.min(finite(profile.opening,ANATOMY.fingerOpening),finite(profile.thumbSpan,ANATOMY.thumbSpan))*(.87+.13*clamp(finite(body.handStability,1),0,1))||diameter<.020)
  return {ok:false,reason:'grip-span',side,posture,diameter};
 const target=midpoint(o),reach=solveReach(body,target,{side,posture,elbow});
 if(!reach.ok)return reach;
 const ob=firstBlock(reach.shoulder,reach.elbow,geometry,o.id,.025)||firstBlock(reach.elbow,reach.wrist,geometry,o.id,.021)||
  firstBlock(reach.wrist,target,geometry,o.id,.007);
 if(ob)return {ok:false,reason:'blocked-arm-path',side,posture,obstruction:ob};
 // Thumb pad on one half of the object, finger pads on the opposed half.
 const sign=side==='left'?-1:1,dir=unit(sub(target,reach.wrist)),cross=mul(unit({x:-dir.z,y:0,z:dir.x}),sign);
 const offsets=[.022,.008,-.006,-.020];
 const point=(where,h,along)=>add(add(add(target,mul(cross,where)),{x:0,y:h,z:0}),mul(dir,along));
 const contacts=[{digit:'thumb',point:point(-diameter/2,.004,0)}];
 for(let i=0;i<Math.min(finite(profile.digits,4),4);i++)contacts.push({digit:['index','middle','ring','little'][i],point:point(diameter*.44,clamp(offsets[i],-o.h*.32,o.h*.32),-.004)});
 if(contacts.some(c=>firstBlock(reach.wrist,c.point,geometry,o.id,.004)))return {ok:false,reason:'blocked-finger-path',side,posture};
 return {...reach,diameter,contacts};
}
export function chooseGrasp(body,o,objects,geometry=sceneGeometry(objects)){
 if(!o||!o.available||o.visible===false||o.held)return {ok:false,reason:'object-unavailable'};
 const post=currentPosture(body);
 if(post==='sleep')return {ok:false,reason:'asleep'};
 const poses=post==='sit'?['sit']:['stand','lean','crouch','kneel'];
 const fails=[];
 for(const pose of poses)for(const side of ['right','left'])for(const elbow of ['natural','over','wide']){
  const r=gripAt(body,o,side,pose,geometry,elbow);
  if(r.ok)return r;
  fails.push(r);
 }
 const rank={'thumb-opposition':1,'too-few-digits':1,'grip-span':1,'blocked-finger-path':2,'blocked-arm-path':2,'arm-range':3};
 const best=fails.sort((a,b)=>(rank[a.reason]??8)-(rank[b.reason]??8))[0];
 return {...best,ok:false};
}
