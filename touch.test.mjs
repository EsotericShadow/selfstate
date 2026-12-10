// His felt body is his visible body. These tests load resident.glb through three.js's own GLTFLoader and
// the renderer's own body driver, then check the sim's touch against that drawn mesh, not against itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {THREE,glbWithoutTextures} from './three-node.mjs';
import {touchBody} from './touch-fixture.mjs';
import {sanitize} from './dist/resident-rig.mjs';
import {newLife,stepLife} from './dist/life.mjs';
import {tickBrain} from './dist/learned-resident.mjs';
import {sceneGeometry,postureShoulder,ANATOMY} from './dist/body-geometry.mjs';
import {Interior} from './dist/perception.mjs';
import {fingerLandmarks} from './dist/resident-landmarks.mjs';
import {createSensoryStream} from './dist/sensory-stream.mjs';
import {createSensoryDialogue} from './dist/sensory-dialogue.mjs';
import {createSubconscious} from './dist/subconscious.mjs';

// The renderer's module imports GLTFLoader, which needs the 'three' mapping registered first.
const {createResidentModel}=await import('./dist/resident-model.mjs');
const weights=JSON.parse(readFileSync(new URL('./dist/checkpoint.json',import.meta.url)));
const scene=new THREE.Scene();
const model=createResidentModel(scene,{buffer:glbWithoutTextures()});
const ready=new Promise((ok,no)=>{const t=setInterval(()=>{if(model.state.ready){clearInterval(t);ok();}if(model.state.error){clearInterval(t);no(Error(model.state.error));}},5);});

// The drawn meshes that make up his outer surface, matched to the touch body's vertex ranges.
function drawnSurface(){
 const meshes=[];model.holder.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o);});
 return touchBody.surface.ranges.map(r=>{
  const name=r.node==='Human'?sanitize(r.mesh)+(r.primitive?'_'+r.primitive:''):sanitize(r.node);
  const mesh=meshes.find(m=>m.name===name);
  assert.ok(mesh,'drawn mesh for '+name);
  assert.equal(mesh.geometry.attributes.position.count,r.count);
  return {...r,mesh};
 });
}
const drawnVertex=(mesh,i)=>{const v=new THREE.Vector3();mesh.getVertexPosition(i,v);return mesh.localToWorld(v);};

// The fixture the forearm tests use: a lowered table, water far across it, a thirsty resident.
function reachWorld(){
 const s=newLife({id:'touch-test',createdAt:'2026-12-09T00:00:00Z'});
 const t=s.objects.find(o=>o.id==='table'),w=s.objects.find(o=>o.id==='water');
 Object.assign(t,{h:.72});Object.assign(w,{x:t.x+.66,y:t.h+.02,z:t.z+t.l/2-.32});
 s.body.thirst=.85;tickBrain(s,null);s.learnedResident.random=2026;
 return s;
}
function states(){
 const out=[['standing',newLife()]];
 const walk=newLife();Object.assign(walk.body,{pose:'walk',stride:1.1});out.push(['walking',walk]);
 const s=reachWorld(),seen=new Set();
 for(let i=0;i<345&&seen.size<3;i++){
  tickBrain(s,weights);stepLife(s,1);
  const h=s.body.handPose,key=h?h.phase+':'+s.body.stance:null;
  if(h&&!seen.has(key)){seen.add(key);out.push(['reach '+key,structuredClone(s)]);}
 }
 for(const stance of ['lean','crouch','kneel']){const k=newLife();k.body.stance=stance;out.push([stance,k]);}
 const sit=newLife(),chair=sit.objects.find(o=>o.id==='chair');Object.assign(sit.body,{pose:'sit',x:chair.x,z:chair.z,y:.44});out.push(['sitting',sit]);
 const bed=newLife(),b=bed.objects.find(o=>o.id==='bed');Object.assign(bed.body,{pose:'sleep',x:b.x,z:b.z,y:.48});out.push(['asleep',bed]);
 return out;
}

test('the sim poses the same skeleton the renderer draws, bone for bone and vertex for vertex',async()=>{
 await ready;
 const surface=drawnSurface();
 for(const [label,s] of states()){
  model.update(s,{});touchBody.pose(s);
  let bones=0,worst=0;
  for(const name of model.bones()){
   const a=model.holder.getObjectByName(name),b=touchBody.skeleton.bones[name];
   assert.ok(b,label+': headless bone '+name);
   a.matrixWorld.elements.forEach((x,i)=>{worst=Math.max(worst,Math.abs(x-b.matrixWorld.elements[i]));});bones++;
  }
  assert.equal(bones,163);
  assert.ok(worst<1e-12,label+': bone matrices differ by '+worst);
  let skin=0;
  for(const r of surface)for(let i=0;i<r.count;i+=5){
   const v=drawnVertex(r.mesh,i),f=touchBody.vertex(r.start+i);
   skin=Math.max(skin,Math.abs(v.x-f[0]),Math.abs(v.y-f[1]),Math.abs(v.z-f[2]));
  }
  assert.ok(skin<1e-9,label+': skinned surface differs by '+skin+' m');
 }
});

test('his shoulders sit where the reach planner puts them, in every stance',async()=>{
 await ready;
 for(const stance of ['stand','lean','crouch','kneel']){
  const s=newLife();Object.assign(s.body,{stance,x:.3,z:-.2,yaw:.7});
  model.update(s,{});
  const mid=['upperarm01L','upperarm01R'].map(n=>model.holder.getObjectByName(n).getWorldPosition(new THREE.Vector3()));
  const c=mid[0].clone().add(mid[1]).multiplyScalar(.5),want=postureShoulder(stance);
  const forward=(c.x-s.body.x)*Math.cos(s.body.yaw)+(c.z-s.body.z)*Math.sin(s.body.yaw);
  assert.ok(Math.abs(c.y-want.y)<.001,stance+' shoulder height '+c.y);
  assert.ok(Math.abs(forward-want.forward)<.001,stance+' shoulder forward '+forward);
  assert.ok(Math.abs(mid[0].distanceTo(mid[1])-ANATOMY.shoulderWidth)<.001);
 }
});

// Independent triangle/box overlap (separating axes), on the drawn mesh.
function triBox(tri,b){
 const c=[(b.min.x+b.max.x)/2,(b.min.y+b.max.y)/2,(b.min.z+b.max.z)/2],h=[(b.max.x-b.min.x)/2,(b.max.y-b.min.y)/2,(b.max.z-b.min.z)/2];
 const v=tri.map(p=>[p.x-c[0],p.y-c[1],p.z-c[2]]),e=[0,1,2].map(i=>v[(i+1)%3].map((x,k)=>x-v[i][k]));
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const axes=[[1,0,0],[0,1,0],[0,0,1],cross(e[0],e[1])];
 for(const u of [[1,0,0],[0,1,0],[0,0,1]])for(const f of e)axes.push(cross(u,f));
 for(const a of axes){
  if(Math.hypot(...a)<1e-12)continue;
  const p=v.map(x=>x[0]*a[0]+x[1]*a[1]+x[2]*a[2]),r=h[0]*Math.abs(a[0])+h[1]*Math.abs(a[1])+h[2]*Math.abs(a[2]);
  if(Math.min(...p)>r+1e-9||Math.max(...p)<-r-1e-9)return false;
 }
 return true;
}
const pointTri=(p,[a,b,c])=>{ // distance from point to triangle
 const ab=b.clone().sub(a),ac=c.clone().sub(a),n=ab.clone().cross(ac).normalize(),d=p.clone().sub(a).dot(n),q=p.clone().sub(n.clone().multiplyScalar(d));
 const inside=[[a,b],[b,c],[c,a]].every(([x,y])=>y.clone().sub(x).cross(q.clone().sub(x)).dot(n)>=-1e-12);
 if(inside)return Math.abs(d);
 return Math.min(...[[a,b],[b,c],[c,a]].map(([x,y])=>{const t=Math.max(0,Math.min(1,p.clone().sub(x).dot(y.clone().sub(x))/y.clone().sub(x).lengthSq()));return p.distanceTo(x.clone().add(y.clone().sub(x).multiplyScalar(t)));}));
};

test('table reach: his drawn forearm meets the table exactly where his receptors fire, and he feels it',async()=>{
 await ready;
 const surface=drawnSurface(),fieldOfTri=new Map();
 for(const l of touchBody.landmarks)for(const t of touchBody.field(l.id).tris)fieldOfTri.set(t.join(','),l.id);
 const interior=new Interior({landmarks:{body:touchBody.landmarks,fingers:fingerLandmarks()}});
 const dialogue=createSensoryDialogue(),sub=createSubconscious();
 const stream=createSensoryStream({interior,dialogue:{observe:f=>{sub.perceive(f);return dialogue.observe(f);}}});
 const s=reachWorld();let first=null,thought=null;
 for(let i=0;i<345&&(!first||!thought&&s.step<first.tick+60);i++){
  tickBrain(s,weights);
  stepLife(s,1,{onContacts:p=>stream.contacts(s,p),onBodySignals:f=>{
   stream.sample(s,f);
   const arm=f.contacts.filter(c=>c.activeArm&&/\.forearm\./.test(c.receptor));
   if(!arm.length||first)return;
   // The renderer draws this same tick's state.
   model.update(s,{});
   const parts=sceneGeometry(s.objects).filter(b=>b.id==='table');
   const visible=new Map();
   for(const r of surface){
    const idx=r.mesh.geometry.index.array;
    for(let t=0;t<idx.length;t+=3){
     const tri=[idx[t],idx[t+1],idx[t+2]];
     const key=tri.map(i=>i+r.start).join(',');if(!fieldOfTri.has(key))continue;
     const pts=tri.map(i=>drawnVertex(r.mesh,i));
     if(parts.some(b=>triBox(pts,b))){const id=fieldOfTri.get(key);visible.set(id,[...(visible.get(id)??[]),pts]);}
    }
   }
   first={tick:f.tick,packets:f.contacts,patches:touchBody.lastPatches(s).filter(p=>p.surface==='table'),visible,
    // Captured now: later ticks keep pressing and would overwrite the latest sensation.
    cell:null,attended:null,broadcast:null,said:null};
  }});
  if(first&&!first.cell){
   const id=first.patches.find(p=>p.receptor.startsWith('right.forearm.')).receptor;
   first.cell=interior.lastSensation(id);first.attended=interior.attention(first.tick).map(e=>e.cell.region);
   first.broadcast=interior.broadcast(first.tick);first.said=JSON.stringify(dialogue.snapshot(first.tick));
  }
  // His train of thought runs at 10 Hz from the same frames.
  const beat=sub.tick(s);
  if(first&&beat&&/forearm/.test(beat.text))thought=beat;
 }
 assert.ok(first,'the forearm reached the table during the approach');
 const felt=new Set(first.patches.map(p=>p.receptor)),seen=new Set(first.visible.keys());
 assert.ok([...seen].some(id=>id.startsWith('right.forearm.')));
 assert.deepEqual([...felt].sort(),[...seen].sort(),'receptors that fired = drawn patches inside the table');
 for(const p of first.patches){
  const at=new THREE.Vector3(...p.point);
  const d=Math.min(...first.visible.get(p.receptor).map(t=>pointTri(at,t)));
  // The reported point is the patch's area-weighted average, so on a curved patch it sits a hair off the skin.
  assert.ok(d<.002,p.receptor+' contact point is '+(d*1000).toFixed(2)+' mm off his drawn surface');
 }
 // Through his senses: the same tick's packet becomes a sensation in his workspace, wins body attention,
 // reaches his sensory dialogue and his subconscious. Nothing here reads the table or its position.
 const {cell,attended}=first;
 assert.equal(cell.address.N,first.tick);assert.equal(cell.region,'right.forearm');assert.ok(cell.pressure>0);
 assert.ok(attended.includes('right.forearm'),'forearm wins body attention: '+attended.join(', '));
 assert.ok(first.broadcast.some(c=>c.kind==='sensation'&&c.region==='right.forearm'),'forearm sensation is broadcast in the workspace');
 assert.match(first.said,/right forearm|right\.forearm/);
 assert.ok(thought,'it surfaces in his 10 Hz train of thought');
 assert.match(thought.text,/my right forearm$/);assert.ok(thought.step-first.tick<=30,'within half a second');
});
