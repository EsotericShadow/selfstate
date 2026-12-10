import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handFrame,handMesh,handTransform,modelVertex,bakedHandFace} from './dist/articulated-hand.mjs';
import {palmPose} from './dist/hand-rig.mjs';
import {anatomy} from './dist/body-map.mjs';
import {newLife,stepLife} from './dist/life.mjs';
import {tickBrain} from './dist/learned-resident.mjs';
import {bindLandmarks,posedLandmark,detailedMesh} from './dist/resident-landmarks.mjs';
import {Interior} from './dist/perception.mjs';
const read=name=>JSON.parse(readFileSync(new URL('./dist/'+name,import.meta.url)));
const m=read('resident-mesh.json');
const base={x:0,y:0,z:0,yaw:0,pose:'idle'};
const close=(a,b)=>{assert.equal(a.length,b.length);assert.ok(a.every((x,i)=>Math.abs(x-b[i])<1e-9));};
test('visible fingertip exactly equals collider pad; all 45 named sites per hand sit on rendered faces',()=>{
 for(const side of ['left','right']){
  const f={side,wrist:{x:1,y:2,z:3},yaw:1.1,pitch:-.61,joints:{index:{mcp:57,pip:43,dip:19},thumb:{cmcOpposition:34,mcp:25,ip:13}}};
  const h=handMesh(f),p=palmPose(f.joints,side),used=new Set(h.triangles.flatMap(t=>t.slice(0,3)));
  assert.equal(Object.keys(h.receptors).length,45);
  for(const [name,index] of Object.entries(h.receptors)){
   assert.ok(used.has(index));assert.ok(h.vertices[index].every(Number.isFinite));
   if(name.endsWith('.tip')){
    const pad=p[name.split('.')[1]].pad;
    close(h.vertices[index],handTransform([pad.x,pad.y,pad.z],f));
   }
  }
 }
});
test('finger flex moves the visible knuckle and tip receptors, not an independent tracker',()=>{
 const f=handFrame(base,'right'),a=handMesh(f),b=handMesh({...f,joints:{index:{mcp:56,pip:51}}});
 for(const part of ['tip','pip-left','dip-right']){
  const id='right.index.'+part;
  assert.ok(Math.hypot(...a.vertices[a.receptors[id]].map((v,i)=>v-b.vertices[b.receptors[id]][i]))>.01);
 }
});
test('all rest-pose finger addresses match rendered landmarks and preserve old IDs',()=>{
 const p=bindLandmarks(m);
 assert.equal(p.fingers.length,90);
 const map=new Map(p.fingers.map(x=>[x.id,x.XYZ]));
 for(const r of anatomy())assert.deepEqual(map.get(r.id),r.XYZ);
});
test('body points attach to actual deformed triangles; the old hand is removed',()=>{
 const p=bindLandmarks(m);
 assert.ok(p.body.length>=550);assert.ok(m.triangles.some(t=>bakedHandFace(m.vertices,t)));
 for(const seg of ['left.shoulder','left.elbow','left.forearm','left.wrist','right.thigh.front','right.knee.front','right.shin','right.ankle','right.heel']){
  assert.equal(p.body.filter(l=>l.region===seg).length,9,seg);
 }
 const body={...base,pose:'sit',headYaw:.6};
 for(const x of p.body){
  const pts=x.faceVertices.map(i=>modelVertex(m.vertices[i],body));
  close(posedLandmark(x,m,body),pts[0].map((_,i)=>(pts[0][i]+pts[1][i]+pts[2][i])/3));
 }
});
test('real local reach routes its physical fingertip into the new mesh-backed workspace',()=>{
 const sensors=new Interior({mesh:detailedMesh(m)}),s=newLife({id:'art-check',createdAt:'2026-12-09T00:00:00Z'});
 const t=s.objects.find(x=>x.id==='table'),w=s.objects.find(x=>x.id==='water');
 Object.assign(w,{y:t.h+.02,z:t.z+t.l/2-.06});
 s.body.thirst=.85;tickBrain(s,null);s.learnedResident.random=2026;
 const heard=[];
 for(let i=0;i<350;i++){
  tickBrain(s,readOnce);stepLife(s,1,{onContacts:packets=>{
   for(const p of packets){
    if(p.phase==='end')continue;
    const f=handFrame(s.body,p.hand),r=sensors.contact(p,f);
    assert.ok(r);
    const h=handMesh(f);
    assert.ok(Object.hasOwn(h.receptors,r.cell));heard.push(r);
   }
  }});
 }
 assert.ok(heard.length>0);assert.equal(s.cognition.outcome.success,true);
});
const readOnce=read('checkpoint.json');
test('an exact rendered knee landmark can receive a body-space sensation and win attention',()=>{
 const landmarks=bindLandmarks(m), w=new Interior({mesh:detailedMesh(m),landmarks});
 const p=landmarks.body.find(l=>l.region==='right.knee.front');
 const c=w.landmarkContact(p.id,{tick:0,pressure:.99});
 assert.equal(w.broadcast(0)[0],c);
 assert.deepEqual([c.address.X,c.address.Y,c.address.Z],p.XYZ);
 assert.throws(()=>w.landmarkContact('unknown',{tick:0,pressure:1}));
});
