// One pose for the resident's body, shared by what you see and what he feels.
// The renderer applies it to the bones three.js loaded from resident.glb; the simulation applies it to a
// headless copy of the same skeleton (built here from the same file) to skin his touch receptors.
// Same code, same inputs, same bone matrices. Character frame: +Z forward, +Y up, +X his left.
import {Group,Object3D,Bone,Vector3,Quaternion,Matrix4} from './vendor/three/three.core.js';
import {postureShoulder,postureEye} from './body-geometry.mjs';
import {residentHandFrames} from './resident-hand-input.mjs';

export const sanitize=n=>n.replace(/\s/g,'_').replace(/[\[\]\.:\/]/g,'');
const DEG=Math.PI/180;
const X=new Vector3(1,0,0),Y=new Vector3(0,1,0),Z=new Vector3(0,0,1);
const DIGITS={thumb:1,index:2,middle:3,ring:4,little:5};
const STANCE_CACHE=new Map();
// Seat and mattress placement: how far his pelvis joint sits above the surface he rests on.
// Measured so the deepest skin point compresses the cushion by about a centimetre.
export const SIT_ROOT=.132, SLEEP_LIFT=.118;

// Face shapes that follow from his state in the sim, shown on his face and present in what he feels:
// eyes shut while asleep, and blinks on a sim-time schedule (about one every four seconds, 8 ticks long).
export const FACE_SHAPES=Object.freeze(['eyeBlinkLeft','eyeBlinkRight']);
export function faceShapes(s){
 const step=Number.isSafeInteger(s?.step)?s.step:0,cycle=Math.floor(step/97);
 const blink=s?.body?.pose==='sleep'||((Math.imul(cycle+1,2654435761)>>>0)%5<2&&step%97<8)?1:0;
 return {eyeBlinkLeft:blink,eyeBlinkRight:blink};
}
// A skeleton with no meshes, mirroring what GLTFLoader builds: Scene group > rig node > bones.
export function headlessSkeleton({json}){
 const joints=new Set(json.skins.flatMap(s=>s.joints)),made=new Map();
 const make=i=>{
  if(made.has(i))return made.get(i);
  const n=json.nodes[i],o=joints.has(i)?new Bone():new Object3D();
  o.name=sanitize(n.name??'');
  if(n.matrix)new Matrix4().fromArray(n.matrix).decompose(o.position,o.quaternion,o.scale);
  else{if(n.translation)o.position.fromArray(n.translation);if(n.rotation)o.quaternion.fromArray(n.rotation);if(n.scale)o.scale.fromArray(n.scale);}
  made.set(i,o);
  for(const c of n.children??[])if(json.nodes[c].mesh===undefined)o.add(make(c));
  return o;
 };
 const holder=new Group(),scene=new Group();holder.add(scene);
 for(const i of json.scenes[json.scene??0].nodes)scene.add(make(i));
 const bones={};holder.traverse(o=>{if(o.isBone)bones[o.name]=o;});
 return {holder,bones,nodes:made};
}

// Pose a skeleton from the simulation state. Works on either skeleton; never writes to the sim.
export function createPoser({holder,bones}){
 const B=name=>bones[sanitize(name)];
 const v1=new Vector3(),v2=new Vector3(),v3=new Vector3(),v4=new Vector3(),v5=new Vector3();
 const q1=new Quaternion(),q2=new Quaternion(),q3=new Quaternion(),q4=new Quaternion();
 const rest={},restPos={};
 for(const [k,b] of Object.entries(bones)){
  rest[k]=b.quaternion.clone();restPos[k]=b.position.clone();
  // Nothing reads bones' Euler angles; skip three.js re-deriving them on every quaternion write.
  b.quaternion._onChange(()=>{});
 }
 holder.position.set(0,0,0);holder.quaternion.identity();holder.updateMatrixWorld(true);
 const pelvisHeight=B('root').getWorldPosition(new Vector3()).y;
 // Rest-pose facts in his own frame, used to keep feet planted and flat.
 const restFoot={},restFootQ={};
 for(const S of ['L','R']){restFoot[S]=B('foot.'+S).getWorldPosition(new Vector3());restFootQ[S]=B('foot.'+S).getWorldQuaternion(new Quaternion());}

 const restList=Object.entries(rest).map(([k,q])=>[bones[k],q]),rootBone=B('root');
 // Only the root's position is ever moved by the poser; every bone's rotation is.
 function resetPose(){
  for(const [b,q] of restList)b.quaternion.copy(q);
  rootBone.position.copy(restPos.root);
 }
 // Rotate a bone about an axis given in the character's own frame.
 function turn(name,axis,angle){
  const b=B(name);if(!b||!angle)return;
  b.parent.updateWorldMatrix(true,false);
  const pw=b.parent.getWorldQuaternion(q2),wa=v1.copy(axis).applyQuaternion(holder.quaternion).normalize();
  q1.setFromAxisAngle(wa,angle);
  q3.copy(pw).invert().multiply(q1).multiply(pw);
  b.quaternion.premultiply(q3);
 }
 // Swing a bone so the given child joint points at a world target (minimal rotation, keeps twist).
 function aim(name,childName,target){
  const b=B(name),c=B(childName);if(!b||!c)return;
  b.updateWorldMatrix(true,true);
  const p=b.getWorldPosition(v1),cur=c.getWorldPosition(v2).sub(p).normalize(),want=v3.copy(target).sub(p);
  if(want.lengthSq()<1e-8)return;want.normalize();
  q1.setFromUnitVectors(cur,want);
  const wq=b.getWorldQuaternion(q2),pq=b.parent.getWorldQuaternion(q3).invert();
  b.quaternion.copy(pq.multiply(q1.multiply(wq)));
 }
 // Two-bone IK: put the end joint on target with the middle joint bending toward the pole.
 function twoBone(top,mid,end,target,pole){
  const up=B(top),lo=B(mid),wr=B(end);if(!up||!lo||!wr)return;
  holder.updateMatrixWorld(true);
  const s=up.getWorldPosition(v1).clone(),e=lo.getWorldPosition(v2).clone(),w=wr.getWorldPosition(v3).clone();
  const a=s.distanceTo(e),b=e.distanceTo(w),t=v4.copy(target).sub(s);let d=t.length();
  d=Math.min(Math.max(d,Math.abs(a-b)+1e-3),a+b-1e-3);t.setLength(d);
  const cosA=(a*a+d*d-b*b)/(2*a*d),along=a*cosA,height=Math.sqrt(Math.max(0,a*a-along*along));
  const dir=t.clone().normalize(),bend=v5.copy(pole).sub(s);bend.sub(dir.clone().multiplyScalar(bend.dot(dir)));
  if(bend.lengthSq()<1e-8)bend.copy(Y).negate();bend.normalize();
  const joint=s.clone().add(dir.multiplyScalar(along)).add(bend.multiplyScalar(height));
  aim(top,mid,joint);
  aim(mid,end,s.clone().add(t));
 }
 const arm=(side,target,pole)=>{const S=side==='left'?'L':'R';twoBone('upperarm01.'+S,'lowerarm01.'+S,'wrist.'+S,target,pole);};
 const leg=(S,target,pole)=>twoBone('upperleg01.'+S,'lowerleg01.'+S,'foot.'+S,target,pole);
 // Give a bone a fixed orientation in his own frame (feet flat on the floor).
 function holdOrientation(name,charQ){
  const b=B(name);if(!b)return;
  b.parent.updateWorldMatrix(true,false);
  const pq=b.parent.getWorldQuaternion(q2).invert();
  b.quaternion.copy(pq.multiply(q3.copy(holder.quaternion).multiply(charQ)));
 }
 function fingers(side,joints){
  const S=side==='left'?'L':'R',sign=side==='left'?1:-1;
  for(const [digit,n] of Object.entries(DIGITS)){
   const j=joints?.[digit]??{};
   const flex=digit==='thumb'?[j.cmcOpposition??10,j.mcp??10,j.ip??8]:[j.mcp??12,j.pip??18,j.dip??10];
   flex.forEach((deg,i)=>{const b=B(`finger${n}-${i+1}.${S}`);if(b)b.quaternion.multiply(q4.setFromAxisAngle(X,deg*DEG*(digit==='thumb'?.6*sign:1)));});
  }
 }
 const charDir=([x,y,z])=>new Vector3(x,y,z).applyQuaternion(holder.quaternion);
 const toWorld=p=>p.clone().applyQuaternion(holder.quaternion).add(holder.position);
 const shoulderMid=()=>{holder.updateMatrixWorld(true);return B('upperarm01.L').getWorldPosition(new Vector3()).add(B('upperarm01.R').getWorldPosition(new Vector3())).multiplyScalar(.5);};

 // Lowered stances: pelvis drops and moves back, the trunk pitches forward over planted feet (or knees),
 // and the neck extends to keep his eyes up. Solved once per stance: his shoulders land exactly where the
 // sim's reach planner puts them; hip height and neck extension (within a 75 degree neck) are chosen to bring
 // his eyes as close as his body allows to where the sim's eyes are for that stance.
 const STANCE={lean:{hips:[.80,.97]},crouch:{hips:[.33,.62]},kneel:{hips:[.34,.53],knees:true}};
 const NECK=[['neck01',.25],['neck02',.3],['head',.45]];
 function stanceBase(p){
  B('root').position.copy(restPos.root).add(v1.set(0,-p.drop,p.back));
  turn('root',X,p.pitch*.40);turn('spine04',X,p.pitch*.30);turn('spine02',X,p.pitch*.30);
 }
 const neckLift=angle=>{for(const [n,w] of NECK)turn(n,X,-angle*w);};
 const eyeMid=()=>{holder.updateMatrixWorld(true);return B('eye.L').getWorldPosition(new Vector3()).add(B('eye.R').getWorldPosition(new Vector3())).multiplyScalar(.5);};
 // Both skeletons (drawn and felt) have identical rest data, so the solve runs once and is shared.
 const restKey=Object.keys(rest).length+':'+Object.values(restPos).map(p=>p.toArray().join(',')).join(';')+':'+Object.values(rest).map(q=>q.toArray().join(',')).join(';');
 const stances=STANCE_CACHE.get(restKey)??{};
 if(!STANCE_CACHE.has(restKey))for(const [name,cfg] of Object.entries(STANCE)){
  const target=postureShoulder(name),eye=postureEye(name);
  let best=null;
  for(let hip=cfg.hips[0];hip<=cfg.hips[1]+1e-9;hip+=.01){
   const p={knees:!!cfg.knees,drop:restPos.root.y-hip,back:0,pitch:0,neck:0};
   let lo=0,hi=1.6;
   for(let i=0;i<34;i++){p.pitch=(lo+hi)/2;resetPose();stanceBase(p);if(shoulderMid().y>target.y)lo=p.pitch;else hi=p.pitch;}
   resetPose();stanceBase(p);p.back=target.forward-shoulderMid().z;
   // Feet stay planted (or knees down): the hips must stay within reach of them, and roughly over them.
   resetPose();stanceBase(p);holder.updateMatrixWorld(true);
   let bad=Math.max(0,-p.back-.38);
   if(!cfg.knees)for(const S of ['L','R']){const d=B('upperleg01.'+S).getWorldPosition(new Vector3()).distanceTo(restFoot[S]);bad+=Math.max(0,d-.89)+Math.max(0,.22-d);}
   for(let a=0;a<=75*DEG+1e-9;a+=1.5*DEG){
    resetPose();stanceBase(p);neckLift(a);
    const e=eyeMid(),err=Math.hypot(e.y-eye.y,e.z-eye.forward)+bad*4;
    if(!best||err<best.err)best={err,p:{...p,neck:a},eye:{y:e.y,forward:e.z}};
   }
  }
  resetPose();stances[name]=Object.freeze({...best.p,eyeError:best.err,eye:Object.freeze(best.eye)});
 }
 STANCE_CACHE.set(restKey,stances);
 holder.updateMatrixWorld(true);

 function legsFor(stance,p){
  if(!p)return;
  holder.updateMatrixWorld(true);
  if(!p.knees){
   for(const S of ['L','R']){
    const side=S==='L'?1:-1;
    leg(S,toWorld(restFoot[S]),toWorld(v1.set(restFoot[S].x+side*.08,restFoot[S].y+.45,restFoot[S].z+.9)));
    holdOrientation('foot.'+S,restFootQ[S]);
   }
   return;
  }
  // Kneeling: knees down on the floor ahead of the hips, shins back along the floor, toes tucked.
  for(const S of ['L','R']){
   const hip=B('upperleg01.'+S).getWorldPosition(new Vector3());
   const thigh=hip.distanceTo(B('lowerleg01.'+S).getWorldPosition(new Vector3()));
   const shin=B('lowerleg01.'+S).getWorldPosition(new Vector3()).distanceTo(B('foot.'+S).getWorldPosition(new Vector3()));
   const hipChar=hip.clone().sub(holder.position).applyQuaternion(q1.copy(holder.quaternion).invert());
   const down=Math.max(.05,hipChar.y-.075),ahead=Math.sqrt(Math.max(0,thigh*thigh-down*down));
   const knee=new Vector3(hipChar.x,.075,hipChar.z+ahead);
   aim('upperleg01.'+S,'lowerleg01.'+S,toWorld(knee));
   aim('lowerleg01.'+S,'foot.'+S,toWorld(new Vector3(knee.x,.085,knee.z-shin)));
   aim('foot.'+S,'toe1-1.'+S,toWorld(new Vector3(knee.x,.02,knee.z-shin-.04)));
  }
 }

 // stride: walk phase (radians), advanced by the sim as he walks.
 function pose(s){
  const b=s.body??{},pose=b.pose??'idle',objects=s.objects??[];
  resetPose();
  let face=b.yaw??0;
  if(pose==='sit'){const chair=objects.find(o=>o.kind==='chair');if(chair)face=-Math.PI/2+(chair.yaw??0);}
  if(pose==='sleep'){
   const bed=objects.find(o=>o.kind==='bed');
   const by=(bed?.yaw??0),cx=bed?.x??b.x,cz=bed?.z??b.z,top=(bed?.h??.57)-.02;
   // On his back along the bed, head toward the headboard (the bed's -z end).
   const m=new Matrix4().makeBasis(new Vector3(1,0,0),new Vector3(0,0,-1),new Vector3(0,1,0));
   holder.quaternion.setFromRotationMatrix(m).premultiply(q1.setFromAxisAngle(Y,-by));
   holder.position.set(cx,top+SLEEP_LIFT,cz+pelvisHeight-.05);
  }else{
   holder.quaternion.setFromAxisAngle(Y,Math.PI/2-face);
   // Seated: the chair seat top is .11 above the sim's seated height (b.y).
   holder.position.set(b.x??0,pose==='sit'?(b.y??.44)+.11+SIT_ROOT-pelvisHeight:0,b.z??0);
  }
  holder.updateMatrixWorld(true);
  const stance=pose==='sit'||pose==='sleep'?null:stances[b.stance]??null;
  const walking=pose==='walk'&&!stance,sw=Math.sin(num(b.stride));
  if(pose==='sit'){
   for(const S of ['L','R']){turn('upperleg01.'+S,X,-88*DEG);turn('lowerleg01.'+S,X,88*DEG);}
   turn('spine03',X,6*DEG);
  }else if(stance){
   stanceBase(stance);legsFor(b.stance,stance);
  }else if(walking){
   const st=num(b.stride);
   turn('upperleg01.L',X,-24*DEG*sw);turn('upperleg01.R',X,24*DEG*sw);
   turn('lowerleg01.L',X,Math.max(0,Math.sin(st+1.9))*34*DEG);turn('lowerleg01.R',X,Math.max(0,Math.sin(st+1.9+Math.PI))*34*DEG);
   turn('spine04',Y,4*DEG*sw);
  }
  // Breathing: a slight chest lift.
  turn('spine02',X,-Math.sin(num(b.breathPhase)*Math.PI*2)*.8*DEG);
  // Head: the sim's yaw and pitch are gaze angles; undo the trunk's pitch first so they stay true.
  const hy=-(b.headYaw||0),hp=-(b.headPitch||0)-(stance?stance.neck:0);
  for(const [n,w] of [['neck01',.25],['neck02',.3],['head',.45]]){turn(n,Y,hy*w);turn(n,X,hp*w);}
  holder.updateMatrixWorld(true);
  const hand=b.handPose,reaching=hand?.wrist&&hand.elbow&&(hand.side==='left'||hand.side==='right')&&pose!=='sleep'?hand.side:null;
  for(const side of ['left','right']){
   if(side===reaching)continue;
   const out=side==='left'?1:-1,swing=out*sw*(walking?1:0)*.16;
   const sh=B('upperarm01.'+(side==='left'?'L':'R'));if(!sh)continue;
   const S=sh.getWorldPosition(new Vector3());
   // Hanging arms keep his fingertips off the floor when he is low; lying down, "down" is toward his feet.
   const hang=pose==='sleep'?.50:Math.min(.53,Math.max(.2,S.y-.30));
   const local=pose==='sit'?[out*.07,-.30,.30]:[out*(pose==='sleep'?.14:.10),-hang,pose==='sleep'?-.03:.05+swing];
   const pole=pose==='sit'?[out*.12,-.22,-.05]:[out*.14,-.25,-.18];
   arm(side,S.clone().add(charDir(local)),S.clone().add(charDir(pole)));
  }
  if(reaching)arm(reaching,new Vector3(hand.wrist.x,hand.wrist.y,hand.wrist.z),new Vector3(hand.elbow.x,hand.elbow.y,hand.elbow.z));
  const frame=residentHandFrames(b)[0];
  fingers('left',hand?.side==='left'?frame?.joints??jointsFor(hand):null);
  fingers('right',hand?.side==='right'?frame?.joints??jointsFor(hand):null);
  holder.updateMatrixWorld(true);
 }
 function eyeCenter(){
  const l=B('eye.L'),r=B('eye.R');if(!l||!r)return null;
  return l.getWorldPosition(new Vector3()).add(r.getWorldPosition(new Vector3())).multiplyScalar(.5);
 }
 return {pose,eyeCenter,pelvisHeight,stances,B};
}
function num(x){return Number.isFinite(x)?x:0;}
// Approach/grasp frames carry no finger angles; ready the hand by phase.
function jointsFor(hand){
 if(!hand)return null;
 if(hand.phase==='grasp'||hand.phase==='carry'||hand.phase==='lift')return {thumb:{cmcOpposition:35,mcp:22,ip:8},index:{mcp:40,pip:55,dip:25},middle:{mcp:45,pip:60,dip:28},ring:{mcp:48,pip:62,dip:30},little:{mcp:50,pip:64,dip:30}};
 return null;
}
