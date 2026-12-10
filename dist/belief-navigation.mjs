// Sparse, bounded navigation memory. Inputs are anonymous measured rays,
// proprioception and executed bump feedback. No room entities or colliders.
const CELL=.25,cap=2048;
const key=(x,z)=>x+':'+z;
const snap=x=>Math.round(x/CELL);
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&Math.abs(p.x)<=64&&Math.abs(p.z)<=64;
export class BeliefNavigation {
 #grid=new Map();
 #write(x,z,value,at){
  const k=key(x,z),prior=this.#grid.get(k);
  // A coincident free estimate never erases a positive cue in the same scan.
  if(prior?.tick===at&&prior.value==='blocked'&&value==='free')return;
  this.#grid.delete(k);this.#grid.set(k,{value,tick:at});
  if(this.#grid.size>cap)this.#grid.delete(this.#grid.keys().next().value);
 }
 #at(x,z,tick){
  const p=this.#grid.get(key(x,z));
  return !p||tick-p.tick>1200?'unknown':p.value;
 }
 observe(eye,readings,tick){
  if(!finite(eye)||!Number.isFinite(eye.y)||eye.y<=0||eye.y>3||
     !Number.isFinite(eye.yaw)||!Number.isFinite(eye.pitch)||
     !Number.isSafeInteger(tick)||tick<0||!Array.isArray(readings)||readings.length>64)throw TypeError('Invalid nav sensor input');
  this.#write(snap(eye.x),snap(eye.z),'free',tick);
  const cy=Math.cos(eye.yaw),sy=Math.sin(eye.yaw),cp=Math.cos(eye.pitch),sp=Math.sin(eye.pitch);
  for(const p of readings){
   if(!p?.visible||!Number.isFinite(p.light)||p.light<.35||!Number.isFinite(p.depth)||p.depth<=.05||p.depth>8||
      !Number.isFinite(p.bearing)||!Number.isFinite(p.elevation))continue;
   const lateral=Math.sin(p.bearing)*Math.cos(p.elevation),up=Math.sin(p.elevation),fwd=Math.cos(p.bearing)*Math.cos(p.elevation);
   const horizontal=cp*fwd-sp*up,dx=cy*horizontal-sy*lateral,dy=sp*fwd+cp*up,dz=sy*horizontal+cy*lateral;
   // Only clear ray segments within the body-clearance sampling band count.
   for(let t=.17;t<p.depth-.17;t+=.16){
    const y=eye.y+dy*t;if(y>=.08&&y<=.62)this.#write(snap(eye.x+dx*t),snap(eye.z+dz*t),'free',tick);
   }
   const y=eye.y+dy*p.depth,x=snap(eye.x+dx*p.depth),z=snap(eye.z+dz*p.depth);
   if(y>=.11&&y<=.86)this.#write(x,z,'blocked',tick);
   else if(y>=-.09&&y<=.09)this.#write(x,z,'free',tick);
  }
 }
 bump(where,tick){
  if(!finite(where)||!Number.isSafeInteger(tick)||tick<0)throw TypeError('Invalid bump');
  this.#write(snap(where.x),snap(where.z),'blocked',tick);
 }
 status(where,tick){
  if(!finite(where)||!Number.isSafeInteger(tick)||tick<0)throw TypeError('Invalid position or tick');
  return this.#at(snap(where.x),snap(where.z),tick);
 }
 plan(start,goal,tick){
  if(!finite(start)||!finite(goal)||!Number.isSafeInteger(tick)||tick<0)throw TypeError('Invalid path request');
  const sx=snap(start.x),sz=snap(start.z),gx=snap(goal.x),gz=snap(goal.z);
  const k0=key(sx,sz),queue=[[sx,sz,k0]],parents=new Map([[k0,null]]);
  const measure=(x,z)=>Math.abs(x-gx)+Math.abs(z-gz);
  let frontier=null;
  const getPath=k=>{
   const rev=[];for(let pos=k;pos&&pos!==k0;pos=parents.get(pos)){
    const [x,z]=pos.split(':').map(n=>Number(n)*CELL);rev.push({x,z});
   }
   return rev.reverse();
  };
  for(let i=0;i<queue.length&&i<cap;i++){
   const [x,z,k]=queue[i];
   if(x===gx&&z===gz)return {kind:'known-route',path:getPath(k)};
   for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
    const u=x+dx,v=z+dz,dest=key(u,v),status=this.#at(u,v,tick);
    if(status==='blocked'||parents.has(dest))continue;
    if(status==='unknown'){
     const h=measure(u,v)+measure(x,z)*.04;
     if(!frontier||h<frontier.h)frontier={x:u,z:v,parent:k,h};
     continue;
    }
    parents.set(dest,k);queue.push([u,v,dest]);
   }
  }
  return frontier?{kind:'explore',path:getPath(frontier.parent),probe:{x:frontier.x*CELL,z:frontier.z*CELL}}:{kind:'blocked',path:[]};
 }
}
