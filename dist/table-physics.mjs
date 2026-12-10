// Planar 60 Hz rigid-body milestone. The table cannot tip or lift in this pass.
import {handTransform} from './articulated-hand.mjs';
import {palmPose} from './hand-rig.mjs';
const DT=1/60, PAD=.009, G=9.81, MU_STATIC=.42, MU_KINETIC=.33;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const rotate=(x,z,a)=>[x*Math.cos(a)-z*Math.sin(a),x*Math.sin(a)+z*Math.cos(a)];
const v=(x=0,y=0,z=0)=>({x,y,z});
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const states=new WeakMap();
const radius=(t,axis)=>{const [x,z]=rotate(...axis,-(t.yaw??0));return Math.abs(x)*t.w/2+Math.abs(z)*t.l/2;};
export function tableBlocks(t,x,z,pad=0){
 const [u,w]=rotate(x-t.x,z-t.z,-(t.yaw??0));
 return Math.abs(u)<t.w/2+pad&&Math.abs(w)<t.l/2+pad;
}
function overlaps(a,b){
 const bx=b.x-a.x,bz=b.z-a.z;
 return [a,b].flatMap(t=>[rotate(1,0,t.yaw??0),rotate(0,1,t.yaw??0)]).every(n=>
  Math.abs(bx*n[0]+bz*n[1])<radius(a,n)+radius(b,n)-1e-6);
}
function safe(t,obstacles,bounds){
 return Math.abs(t.x)+radius(t,[1,0])<=bounds.x&&Math.abs(t.z)+radius(t,[0,1])<=bounds.z&&!obstacles.some(o=>overlaps(t,o));
}
function pads(h){
 if(!finite(h.wrist)||!Number.isFinite(h.yaw)||(h.side!=='left'&&h.side!=='right'))return [];
 return Object.entries(palmPose(h.joints,h.side)).map(([digit,{pad}])=>{
  const [x,y,z]=handTransform([pad.x,pad.y,pad.z],h);
  return {hand:h.side,digit,p:v(x,y,z)};
 });
}
function hit(p,t){
 if(p.y+PAD<t.h-.095||p.y-PAD>t.h+.020)return null;
 const [x,z]=rotate(p.x-t.x,p.z-t.z,-(t.yaw??0)),a=t.w/2,b=t.l/2;
 const qx=clamp(x,-a,a),qz=clamp(z,-b,b);
 let dx=x-qx,dz=z-qz,depth;
 const dist=Math.hypot(dx,dz);
 if(dist>=PAD)return null;
 if(dist>1e-8){dx/=dist;dz/=dist;depth=PAD-dist;}
 else {
  const ex=a-Math.abs(x),ez=b-Math.abs(z);
  if(Math.min(ex,ez)>PAD*3)return null; // deeply embedded/teleported samples never push
  if(ex<ez){dx=Math.sign(x)||1;dz=0;}else{dx=0;dz=Math.sign(z)||1;}
  depth=PAD+Math.min(ex,ez);
 }
 const [nx,nz]=rotate(dx,dz,t.yaw??0),[rx,rz]=rotate(dx&&dist<1e-8?dx*a:qx,dz&&dist<1e-8?dz*b:qz,t.yaw??0);
 return {normal:v(nx,0,nz),point:v(t.x+rx,clamp(p.y,t.h-.095,t.h+.020),t.z+rz),depth};
}
function cross(x,z,fx,fz){return x*fz-z*fx;}
export function stepTablePhysics(world,hands,bounds,tick,owner='manual'){
 const t=world.objects.find(o=>o.id==='table'&&o.available&&o.solid);
 if(!t)return [];
 const s=states.get(t)??{vx:0,vz:0,w:0,positions:new Map(),contacts:new Map()};
 states.set(t,s);
 if(s.owner!==owner){s.positions.clear();s.owner=owner;}
 if(s.positions.size===0&&!s.contacts.size&&!hands.length&&!s.vx&&!s.vz&&!s.w)return [];
 const mass=24, plank=.72*mass, legs=mass-plank;
 const feet=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,z])=>rotate(x*(t.w/2-.12),z*(t.l/2-.12),t.yaw??0));
 const inertia=plank*(t.w*t.w+t.l*t.l)/12+legs*(feet[0][0]**2+feet[0][1]**2+.12**2/6);
 function apply(x,z,ix,iz){s.vx+=ix/mass;s.vz+=iz/mass;s.w+=cross(x,z,ix,iz)/inertia;}
 const next=new Map(),observed=new Map();
 for(const sample of hands.slice(0,2).flatMap(pads)){
  const {p,digit,hand}=sample,id=`${t.id}:${hand}:${digit}:distal`;
  if(next.has(id))continue;
  const old=s.positions.get(id);next.set(id,p);if(!old)continue;
  const speed=v((p.x-old.x)/DT,(p.y-old.y)/DT,(p.z-old.z)/DT);
  if(Math.hypot(speed.x,speed.y,speed.z)>2.4)continue; // teleport rejection, not a force clamp
  const c=hit(p,t);if(!c)continue;
  const {point,normal:n,depth}=c,rx=point.x-t.x,rz=point.z-t.z;
  const dx=speed.x-(s.vx-s.w*rz),dz=speed.z-(s.vz+s.w*rx);
  const vn=dx*n.x+dz*n.z, slip=v(dx-vn*n.x,speed.y,dz-vn*n.z);
  const j=clamp((Math.min(depth,.018)*1100-6*vn)*DT,0,1.35);
  const speedT=Math.hypot(slip.x,slip.z);
  const factor=speedT>0?Math.min(j*.36/speedT,.14):0;
  // Normal points table->hand. Report impulse ON THE HAND; table receives its negative.
  const friction=v(-slip.x*factor,0,-slip.z*factor);
  apply(rx,rz,-j*n.x-friction.x,-j*n.z-friction.z);
  observed.set(id,{tick,dt:DT,bodyId:t.id,contactId:id,hand,digit,link:'distal',point,normal:n,
   normalImpulseNs:j,tangentialImpulseOnHandNs:friction,relativeTangentialVelocityMps:slip,
   phase:s.contacts.has(id)?'persist':'begin'});
 }
 // Project velocity into the friction cone at four distinct floor support points.
 // Equal support loads are the flat-floor assumption; inertia comes from plank plus legs.
 const floor=feet.map(([x,z])=>({x,z,ix:0,iz:0}));
 for(let it=0;it<8;it++)for(const f of floor){
  const {x,z}=f, ux=s.vx-s.w*z,uz=s.vz+s.w*x;
  const invM=1/mass, a=invM+z*z/inertia,b=-x*z/inertia,d=invM+x*x/inertia,det=a*d-b*b;
  let ix=f.ix+(-d*ux+b*uz)/det,iz=f.iz+(b*ux-a*uz)/det;
  const mag=Math.hypot(ix,iz);
  const normal=mass*G*DT/4;
  if(mag>MU_STATIC*normal){ix*=MU_KINETIC*normal/mag;iz*=MU_KINETIC*normal/mag;}
  apply(x,z,ix-f.ix,iz-f.iz);f.ix=ix;f.iz=iz;
 }
 if(Math.hypot(s.vx,s.vz)<.0008)s.vx=s.vz=0;
 if(Math.abs(s.w)<.001)s.w=0;
 if(s.vx||s.vz||s.w){
  const b=world.body, obstacles=world.objects.filter(o=>o!==t&&o.available&&o.solid);
  if(b&&Number.isFinite(b.x)&&Number.isFinite(b.z))obstacles.push({x:b.x,z:b.z,w:.43,l:.43});
  const start={x:t.x,z:t.z,yaw:t.yaw??0};
  const incr={x:s.vx*DT,z:s.vz*DT,yaw:s.w*DT};
  let f=0;
  for(let i=1;i<=4;i++){
   const u=i/4;if(!safe({...t,x:start.x+u*incr.x,z:start.z+u*incr.z,yaw:start.yaw+u*incr.yaw},obstacles,bounds))break;
   f=u;
  }
  if(f<1)s.vx=s.vz=s.w=0; // conservative inelastic obstacle response
  if(f){
   Object.assign(t,{x:start.x+f*incr.x,z:start.z+f*incr.z,yaw:start.yaw+f*incr.yaw,revision:t.revision+1});
   for(const o of world.objects)if(o.surface===t.id&&o.available&&!o.held&&!o.contained){
    const [x,z]=rotate(o.x-start.x,o.z-start.z,t.yaw-start.yaw);
    Object.assign(o,{x:t.x+x,z:t.z+z,revision:o.revision+1});
   }
  }
 }
 const out=[...observed.values()];
 for(const [id,last] of s.contacts)if(!observed.has(id))out.push({...last,tick,phase:'end',normalImpulseNs:0,tangentialImpulseOnHandNs:v(),relativeTangentialVelocityMps:v()});
 s.positions=next;s.contacts=observed;
 return out;
}
