import {ANATOMY,eyePose,sceneGeometry,segmentBox} from './body-geometry.mjs';

// Fixed angular channels cannot disclose the number or iteration order of
// world objects. Denser central sampling approximates a fovea.
const offsets=Object.freeze([-1,-.58,-.18,0,.18,.58,1]);
export const ROOM_OPTICS_CHANNELS=49;
const near=.05;
const round=(x,step,places)=>Number((Math.round(x/step)*step).toFixed(places));
const unit=n=>Math.min(1,Math.max(0,n));
const add=(p,d,r)=>({x:p.x+d.x*r,y:p.y+d.y*r,z:p.z+d.z*r});
const direction=(yaw,pitch,bearing,elevation)=>{
 const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
 // The same camera-axis convention as residentCamera; bearings/elevations are
 // local angles, not approximate global yaw/pitch published to the workspace.
 const right=Math.sin(bearing)*Math.cos(elevation);
 const up=Math.sin(elevation),forward=Math.cos(bearing)*Math.cos(elevation);
 const horizontal=cp*forward-sp*up;
 return {x:cy*horizontal-sy*right,y:sp*forward+cp*up,z:sy*horizontal+cy*right};
};
function canEmitSurface(o,byId){
 if(o.visible===false||o.available===false||o.held===true)return false;
 const known=new Set();
 for(let container=o.contained;container;){
  if(known.has(container))return false;
  known.add(container);
  const parent=byId.get(container);
  if(!parent||parent.open!==true||parent.available===false||parent.held===true||parent.visible===false)return false;
  container=parent.contained;
 }
 return true;
}
// Trusted simulator-side emitter. Only the frozen retinal packet array passes
// to the resident; do not give the workspace the source geometry/world object.
// Treat ambient light and all geometric properties as truth-side only.
export function emitRoomOptics(world,{geometry}={}){
 if(!world?.body||!Array.isArray(world.objects))throw TypeError('Room optics expects a body and world objects');
 const eyes=eyePose(world.body),origin=eyes.center;
 const stability=Number.isFinite(world.body.visualStability)?unit(world.body.visualStability):1;
 const lamp=world.room?.lamp!==false, gain=.84+.16*stability;
 const maxRange=(lamp?5.1:2.15)*(.77+.23*stability);
 // 'geometry' is optional only for the simulation's already-built visibility
 // pass. The default rechecks containment rather than trusting a stale flag.
 const objects=world.objects.filter(Boolean),byId=new Map(objects.map(o=>[o.id,o]));
 const visible=objects.filter(o=>canEmitSurface(o,byId)),activeIds=new Set(visible.map(o=>o.id));
 const obstacles=geometry?geometry.filter(g=>activeIds.has(g.id)):sceneGeometry(visible);
 const out=[];
 for(const e of offsets)for(const b of offsets){
  const bearing=round(b*ANATOMY.horizontalView*gain,.001,3);
  const elevation=round(e*ANATOMY.verticalView*gain,.001,3);
  const ray=direction(eyes.yaw,eyes.pitch,bearing,elevation);
  const from=add(origin,ray,near),to=add(origin,ray,maxRange);
  let depth=Infinity;
  for(const box of obstacles){
   const t=segmentBox(from,to,box);
   if(t!==null)depth=Math.min(depth,near+t*(maxRange-near));
  }
  // Ground-plane evidence is anonymous, just like obstacle returns. Looking
  // down can legitimately hide a farther surface even though the floor is not
  // one of the simulator's named scene objects.
  const floor=ray.y<-.00001?-origin.y/ray.y:Infinity;
  if(floor>=near&&floor<maxRange)depth=Math.min(depth,floor);
  if(!Number.isFinite(depth)){
   out.push(Object.freeze({visible:false,bearing,elevation,depth:0,light:0}));
   continue;
  }
  const angular=1-.18*(Math.abs(b)+Math.abs(e))/2;
  const light=round(unit((lamp?.94:.37)*(1-.46*depth/maxRange)*angular*(.7+.3*stability)),.05,2);
  if(light<.12){
   out.push(Object.freeze({visible:false,bearing,elevation,depth:0,light:0}));
   continue;
  }
  // Return quantized range, never the hit point, object ID, assigned material
  // or hidden enclosure contents. Same seeded world/view gives identical rays.
  const resolution=light<.45?.25:.10;
  out.push(Object.freeze({visible:true,bearing,elevation,depth:Math.max(near,round(depth,resolution,2)),light}));
 }
 return Object.freeze(out);
}
