// The resident's rendered body: a MakeHuman (MPFB2) character with a 163-bone rig, driven each frame
// from the simulation by the shared poser in resident-rig.mjs. His sense of touch poses a headless copy of
// this same skeleton with the same code (body-touch.mjs), so the body you see is the body he feels.
// This module only poses bones and sets face shapes; it never changes the simulation.
import * as THREE from './vendor/three/three.module.js';
import {GLTFLoader} from './vendor/three/addons/loaders/GLTFLoader.js';
import {createPoser,sanitize,faceShapes} from './resident-rig.mjs';

export function createResidentModel(scene,{url='./models/resident.glb',buffer=null,load=null}={}){
 const holder=new THREE.Group();holder.visible=false;scene.add(holder);
 const bones={},morphMeshes=[];
 const state={ready:false,error:null,pelvisHeight:.95};
 let poser=null,mouth=0;

 function fixMaterial(m,meshName){
  const n=((m.name||'')+' '+meshName).toLowerCase();
  if(m.emissive)m.emissive.setRGB(0,0,0);
  m.opacity=1;m.transparent=false;m.depthWrite=true;
  if(/eyebrow|eyelash/.test(n)){
   // Mindfront brows and lashes are strand geometry with no texture: tint them to his hair colour.
   if(!m.map&&m.color)m.color.setRGB(.035,.022,.014);m.side=THREE.DoubleSide;m.alphaTest=0;
  }else if(/hair/.test(n)){m.alphaTest=.58;m.alphaToCoverage=true;m.side=THREE.DoubleSide;}
  // The eyeball and cornea share one texture; the cornea samples a transparent corner, so cut it away.
  else if(/high-poly/.test(n)){m.alphaTest=.5;}
  else if(/casualsuit|shoes|clothes/.test(n)){m.alphaTest=.5;m.side=THREE.DoubleSide;}
  else m.alphaTest=0;
  // MakeHuman skin normal maps are strong (body hair, muscle relief); halve them for a calmer face.
  if(/body|lips|ears|nipple|genitals/.test(n)&&m.normalScale)m.normalScale.set(.45,.45);
  if('roughness' in m){
   if(/body|lips|ears|nipple|genitals/.test(n)){m.roughness=.58;m.metalness=0;}
   else if(/high-poly|eye/.test(n)&&!/brow|lash/.test(n)){m.roughness=.18;m.metalness=0;}
   else if(/nails|teeth|tongue/.test(n)){m.roughness=.4;m.metalness=0;}
   else {m.roughness=Math.max(.55,m.roughness??.8);m.metalness=0;}
  }
  m.needsUpdate=true;
 }

 const loaded=g=>{
  const m=g.scene;holder.add(m);
  m.traverse(o=>{
   if(o.isBone)bones[o.name]=o;
   if(o.isMesh){
    o.frustumCulled=false;o.castShadow=true;o.receiveShadow=true;
    for(const mat of [].concat(o.material))fixMaterial(mat,o.name);
    if(o.morphTargetDictionary)morphMeshes.push(o);
   }
  });
  poser=createPoser({holder,bones});state.pelvisHeight=poser.pelvisHeight;
  state.ready=true;holder.visible=true;
 };
 const failed=e=>{state.error=String(e?.message??e);};
 // From bytes already fetched (shared with his touch body), a pending fetch, or the URL.
 if(buffer)new GLTFLoader().parse(buffer,'',loaded,failed);
 else if(load)load.then(b=>new GLTFLoader().parse(b,'',loaded,failed),failed);
 else new GLTFLoader().load(url,loaded,undefined,failed);

 function morph(name,value){
  for(const m of morphMeshes){const i=m.morphTargetDictionary[name];if(i!==undefined)m.morphTargetInfluences[i]=value;}
 }
 // Pose him from the simulation state: the same pose his touch receptors are skinned with.
 function update(s,{eye=false,talking=false,time=0}={}){
  if(!state.ready)return;
  poser.pose(s);
  // Face: eyes shut asleep and blinking come from the sim (he feels them too); the talking mouth is a
  // display effect of the browser speaking his reply, which the sim does not know about.
  for(const [name,value] of Object.entries(faceShapes(s)))morph(name,value);
  mouth+=((talking?.22+.18*Math.sin(time*17)*Math.sin(time*5.3):0)-mouth)*.35;
  morph('jawOpen',Math.max(0,mouth));morph('aa_02',Math.max(0,mouth*1.4));
  // In his own view the head folds away so the camera is not inside it (display only; touch never sees this).
  const head=bones[sanitize('head')];if(head){head.userData.restScale??=head.scale.clone();head.scale.copy(head.userData.restScale).multiplyScalar(eye?.001:1);}
  holder.updateMatrixWorld(true);
 }
 // Midpoint of his eyes as posed last frame (for the first-person view).
 function eyeCenter(){return state.ready?poser.eyeCenter():null;}
 return {update,eyeCenter,state,holder,bones:()=>Object.keys(bones)};
}
