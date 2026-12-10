import * as lifeAPI from './life.mjs';
import {apartment} from './apartment-state.mjs';
import {tickBrain} from './learned-resident.mjs';
import {eyePose} from './body-geometry.mjs';
import {Interior} from './perception.mjs';
import {createSensoryStream} from './sensory-stream.mjs';
import {createRoomMonitor} from './room-monitor.mjs';
import {createSensoryDialogue} from './sensory-dialogue.mjs';
import {fingerLandmarks} from './resident-landmarks.mjs';
import {createTouchBody} from './body-touch.mjs';
import {useTouchBody} from './body-nerves.mjs';
import {createDictation} from './dictation.mjs';
import {createRoomRenderer} from './room-renderer.mjs';
import {createSubconscious} from './subconscious.mjs';
import {createResidentModel} from './resident-model.mjs';
import {createMind,bodyWords} from './mind.mjs';
const {newLife,stepLife,requestLife,interveneLife,exportLife,importLife}=lifeAPI;
import {bodySystems,tickBodySystems} from './embodied-state.mjs';
import {rememberTurn,contextFor,resolveCallTurn,clearCallMemory,believedCallerKnowledge,noteKnownToCaller} from './call-context.mjs';
import {createPlanBroker,isPlanInterruption} from './plan-broker.mjs';
import {makeSaveJournal} from './save-journal.mjs';
let touch=null, bodySensors=null, sensorOwner=null;
// One file, one body: the renderer draws resident.glb and his sense of touch is built from the same bytes.
// Until it loads he is not drawn and feels nothing (no stand-in body).
const bodyFile=fetch(new URL('./models/resident.glb',import.meta.url)).then(r=>{if(!r.ok)throw Error('Body unavailable');return r.arrayBuffer();});
bodyFile.then(buffer=>{touch=createTouchBody(buffer);useTouchBody(touch);}).catch(()=>{});
const $=id=>document.getElementById(id), W=$('world'), R=createRoomRenderer(W), O=$('overlay'), G=O.getContext('2d');
// Space kept clear of overlaid controls when framing the room (CSS pixels).
const insets={top:72,bottom:24}, framing={...insets};
// His rendered body: a rigged MakeHuman character posed from the sim by the same poser his touch uses.
const model=createResidentModel(R.scene,{load:bodyFile});
const key='room01.apartment.v1', redMotion=matchMedia('(prefers-reduced-motion: reduce)');
let disk=null;try{disk=localStorage;}catch{}
const journal=makeSaveJournal({storage:disk,key,decode:importLife,locks:navigator.locks});
const saved=journal.load();
let brainWeights=null, brainStatus='Loading trained weights…';
fetch(new URL('./checkpoint.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('weights missing');return r.json();}).then(w=>{brainWeights=w;brainStatus='Learned controller';}).catch(()=>{brainStatus='Weights unavailable; the old controller is not running.';});
let s=saved.state??newLife(),storageBlocked=['unavailable','corrupt','recovered-read-only'].includes(saved.kind);
let saveState=storageBlocked?'Saved world not writable. Start a new resident to recover.':'Saved to this browser';
let sensoryDialogue=createSensoryDialogue(), sensoryStream=null;
const listenButton=$('roomMonitor');
const monitor=createRoomMonitor(window.AudioContext??window.webkitAudioContext,on=>{
 listenButton.setAttribute('aria-pressed',String(on));document.body.dataset.audio=on?'on':'off';
});
listenButton.onclick=async()=>{
 if(monitor.enabled){monitor.mute();return;}
 if(!await monitor.enable())sayStatus('Room playback is unavailable. The resident still senses sounds.');
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)monitor.mute();});
addEventListener('pagehide',monitor.mute);
function ensureSensors(){
 if(!touch)return false;
 if(sensorOwner!==s){
  sensorOwner=s;bodySensors=new Interior({landmarks:{body:touch.landmarks,fingers:fingerLandmarks()}});
  sensoryDialogue=createSensoryDialogue();
  // The subconscious perceives the same reduced frames as his dialogue, nothing more.
  const tap={observe:f=>{mindFor().perceive(f);return sensoryDialogue.observe(f);}};
  sensoryStream=createSensoryStream({interior:bodySensors,dialogue:tap,monitor:monitor.play});
 }
 return true;
}
const sensorOptions={
 onContacts(packets){if(ensureSensors())sensoryStream.contacts(s,packets);},
 onBodySignals(frame){if(ensureSensors())sensoryStream.sample(s,frame);}
};
let pov=false;
$('residentView').onclick=()=>{
 pov=!pov;points.clear();
 $('residentView').setAttribute('aria-pressed',String(pov));
 W.setAttribute('aria-label',pov?'First-person view from the resident’s eyes':'The resident and his room');
 draw();
};
const camera={yaw:.56,tilt:.61,scale:1,panX:0,panY:0,follow:true}, points=new Map(), follow={x:0,y:0};
function manualPan(){if(camera.follow){camera.panX+=follow.x;camera.panY+=follow.y;follow.x=follow.y=0;camera.follow=false;}}
function resetView(){Object.assign(camera,{yaw:.56,tilt:.61,scale:1,panX:0,panY:0,follow:true});}
let size={w:0,h:0,pixel:1},hit=[],lookup=null,sel=null,dragged=false,lastSeen=0,focusTime=0,paused=storageBlocked,immersive=false;
let previous=performance.now(), lastDraw=0, lastUI=0,lastSave=0, accumulator=0, cycles=[],missed=0;
function write(){
 if(storageBlocked)return;
 saveMind();
 const payload=exportLife(s);
 void journal.schedule(payload).then(v=>{
  if(v.ok){saveState='Saved to this browser';return;}
  if(v.reason==='other-writer'||v.reason==='read-only'){storageBlocked=true;paused=true;saveState='Another window updated this save. Reload to continue safely.';}
  else saveState='Save failed. The last successful save is intact.';
 }).catch(()=>{saveState='Session could not be saved in this browser.';});
}
addEventListener('pagehide',write);
document.addEventListener('visibilitychange',()=>{if(document.hidden){write();accumulator=0;stopCam();dictation.stop();}});
new ResizeObserver(()=>{const r=W.getBoundingClientRect();size={w:r.width,h:r.height,pixel:Math.min(2,devicePixelRatio)};R.resize(r.width,r.height,size.pixel);O.width=Math.round(r.width*size.pixel);O.height=Math.round(r.height*size.pixel);}).observe(W);
function color(hex,f){const n=parseInt(hex.slice(1),16);return 'rgb('+[(n>>16)&255,(n>>8)&255,n&255].map(k=>Math.min(255,Math.max(0,k*f|0))).join(',')+')';}
const H=(x,a,b)=>Math.min(b,Math.max(a,x)), D=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function draw(){
 const {w,h}=size;if(!w||!h)return; const lit=s.room?.lamp!==false?1:.53;
 const bg=lit>.8?'linear-gradient(160deg,#313936 0%,#141c20 100%)':'linear-gradient(160deg,#1e2529 0%,#141c20 100%)';
 if(W.dataset.bg!==bg){W.style.background=bg;W.dataset.bg=bg;}
 const C=Math.cos(camera.yaw), S=Math.sin(camera.yaw);
 let eye=pov?eyePose(s.body):null;
 // His view sits where his rendered eyes are (posed last frame); the gaze direction stays the sim's.
 if(eye&&model.state.ready){
  const c=model.eyeCenter(),g=(s.body?.yaw??0)+(s.body?.headYaw??0);
  // From the front of the eyes, where his own cheeks would hide his shoulders.
  if(c)eye={...eye,center:{x:c.x+Math.cos(g)*.04,y:c.y+.015,z:c.z+Math.sin(g)*.04}};
 }
 if(eye)R.setEye(eye);
 else{
  // Framing space eases toward the current layout, so opening the call bar moves the camera instead of jumping.
  const ease=redMotion.matches?1:.15;framing.top+=(insets.top-framing.top)*ease;framing.bottom+=(insets.bottom-framing.bottom)*ease;
  const portrait=w<600&&h>w;
  const orbit={yaw:camera.yaw,tilt:camera.tilt,zoom:camera.scale,panX:0,panY:0,insetTop:framing.top,insetBottom:framing.bottom,fitYaw:.56,fitTilt:.61,fit:portrait?'height':'contain'};
  R.setOrbit(orbit);
  // Follow him when the room is bigger than the view, keeping the room's edges outside the view.
  let tx=0,ty=0;
  if(camera.follow&&Number.isFinite(s.body?.x)){
   const e=R.screenBounds(),p=R.project([s.body.x,.9,s.body.z]),top=framing.top,bottom=h-framing.bottom;
   if(p&&e.maxX-e.minX>w)tx=H(w/2-p[0],w-e.maxX,-e.minX);
   if(p&&e.maxY-e.minY>bottom-top)ty=H((top+bottom)/2-p[1],bottom-e.maxY,top-e.minY);
  }
  const k=redMotion.matches?1:.07;
  if(camera.follow){follow.x+=(tx-follow.x)*k;follow.y+=(ty-follow.y)*k;}
  R.setOrbit({...orbit,panX:camera.panX+follow.x,panY:camera.panY+follow.y});
 }
 const scale=R.scale;
 hit=[];R.begin();
 const P=p=>R.project(p);
 lookup=(sx,sy)=>R.groundAt(sx,sy);
 function poly(v,col,mark){R.poly(v,col);if(mark)R.outline(v,mark);}
 function box(x,y,z,a,b,l,co,lighting=lit,yaw=0){
  const c=Math.cos(yaw),s0=Math.sin(yaw);
  const v=[];for(const dy of [0,b])for(const [dx,dz] of [[-a/2,-l/2],[a/2,-l/2],[a/2,l/2],[-a/2,l/2]])v.push([x+dx*c-dz*s0,y+dy,z+dx*s0+dz*c]);
  const faces=[[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7],[4,5,6,7]], N=[[0,-1],[1,0],[0,1],[-1,0]];
  for(let i=0;i<5;i++){
   if(i<4){const nx=N[i][0]*c-N[i][1]*s0,nz=N[i][0]*s0+N[i][1]*c;if(eye?nx*(eye.center.x-x)+nz*(eye.center.z-z)<0:nx*S+nz*C<0)continue;}
   poly(faces[i].map(j=>v[j]),color(co,[.74,.76,.87,.67,1.14][i]*lighting));
  }
 }
 function vessel(x,y,z,base,top,height,co,lighting=lit){
  const n=12;
  for(let i=0;i<n;i++){const a=i*2*Math.PI/n,b=(i+1)*2*Math.PI/n,mid=(a+b)/2;
   poly([[x+base*Math.cos(a),y,z+base*Math.sin(a)],[x+base*Math.cos(b),y,z+base*Math.sin(b)],[x+top*Math.cos(b),y+height,z+top*Math.sin(b)],[x+top*Math.cos(a),y+height,z+top*Math.sin(a)]],color(co,lighting*(.79+.18*Math.cos(mid-.1))));
  }
  const topR=Array.from({length:n},(_,i)=>{const a=i*2*Math.PI/n;return[x+top*Math.cos(a),y+height,z+top*Math.sin(a)];});
  poly(topR,color(co,lighting*1.17));
 }
 // Contact shadows sit just above the rug so they read on every floor surface.
 function shadeDisk(x,y,z,X,Z,a=.3){if(!eye)R.shadow(x,.021,z,X,Z,a);}
 function sphere(x,y,z,r,c1,c2,ratio=1){R.sphere(x,y,z,r,c1,c2,ratio);}
 function stroke(p,q,col,size=.03){R.ribbon(p,q,size,col);}
 function ring(x,y,z,r,col){R.ring(x,y,z,r,col);}
 const outline=[[-4.13,-.145,-3.12],[4.13,-.145,-3.12],[4.13,-.145,3.12],[-4.13,-.145,3.12]];
 poly(outline,color('#654f3d',.63*lit));
 // Slab edges, so the floor has thickness instead of a single sheet.
 box(0,-.145,0,8.26,.138,6.24,'#654f3d',.63*lit);
 for(let z=-3.08,i=0;z<3.08;z+=.26,i++){
  const end=Math.min(z+.254,3.08),varnish=1+Math.sin(i*17.312)*.085;
  poly([[-4.07,0,z],[4.07,0,z],[4.07,0,end],[-4.07,0,end]],color('#9c7b56',lit*varnish));
  for(let k=0;k<3;k++){const x=-4+2.66*k+(i%3)*.61;stroke([x,.004,z],[x,.004,end],color('#5e4739',lit),.008);}
 }
 // Low cutaway boundaries keep furniture and the resident visible from every orbit angle.
 box(0,0,-3.12,8.22,.29,.12,'#766b54');box(-4.11,0,0,.13,.28,6.08,'#766b54');
 if(eye){
  poly([[-4.12,0,-3.13],[4.12,0,-3.13],[4.12,2.75,-3.13],[-4.12,2.75,-3.13]],color('#918678',lit));
  poly([[4.12,0,-3.13],[4.12,0,3.13],[4.12,2.75,3.13],[4.12,2.75,-3.13]],color('#847969',lit));
  poly([[4.12,0,3.13],[-4.12,0,3.13],[-4.12,2.75,3.13],[4.12,2.75,3.13]],color('#908172',lit));
  poly([[-4.12,0,3.13],[-4.12,0,-3.13],[-4.12,2.75,-3.13],[-4.12,2.75,3.13]],color('#a89a81',lit));
 }
 // The window, trim and light are room geometry, not spectator overlays.
 const wx=-1.48,wz=-3.055;
 const day=.5+.5*Math.sin(.92+(s.step??0)/10800*Math.PI*2);
 box(wx,.99,wz,2.04,1.48,.10,'#6a5c48');
 const hz=wz+.06;
 poly([[wx- .92,1.12,hz],[wx+.92,1.12,hz],[wx+.92,2.38,hz],[wx-.92,2.38,hz]],color('#91adb2',.30+.70*day));
 for(const sign of [-1,1]) box(wx+sign*.46,1.09,wz+.08,.031,1.34,.037,'#8d8168');
 box(wx,1.04,wz+.09,2.15,.085,.22,'#a08a67');
 const wallLight=day>.12&&!eye;
 if(wallLight){poly([[-3.91,.019,-2.8],[-1.38,.019,-2.8],[.95,.019,1.2],[-1.0,.019,1.38]],'#f1cd8c'+Math.round(day*53).toString(16).padStart(2,'0'));}
 const rug=[[-1.08,.013,.13],[1.49,.013,.13],[1.49,.013,2.03],[-1.08,.013,2.03]];
 poly(rug,color('#6a765d',lit),color('#9da17d',lit));
 for(let i=0;i<13;i++)poly([[-1.06,.016,.21+i*.144],[1.47,.016,.21+i*.144],[1.47,.016,.226+i*.144],[-1.06,.016,.226+i*.144]],'#39382f33');
 const a=s.body??{x:0,z:0,yaw:0}, held=a.held;
 const frames=[];
 for(const o of s.objects??[]){
  if(o.visible===false||o.available===false||o.hidden===true||o.holder==='cabinet'||o.held||held===o.id)continue;
  const {x,z,id,kind}=o; if(!Number.isFinite(x)||!Number.isFinite(z))continue;
  const y=o.y??({apple:.74,water:.74,book:.74}[kind]??0);
  let top=y+.18,radius=.33;
  switch(kind){
  case 'table':{const a=o.w||1.35,l=o.l||.84, t=o.h||.74;
    shadeDisk(x,0,z,a*.64,l*.63,.43);
    const yaw=o.yaw??0,c=Math.cos(yaw),s0=Math.sin(yaw);
    for(const i of [-1,1])for(const j of [-1,1]){
     const dx=i*(a*.5-.12),dz=j*(l*.5-.12);
     box(x+dx*c-dz*s0,0,z+dx*s0+dz*c,.12,t-.085,.12,'#86664a',lit,yaw);
    }
    box(x,t-.095,z,a,.115,l,'#a87950',lit,yaw);top=t;radius=.66;break;}
  case 'chair':{
    shadeDisk(x,0,z,.45,.43,.48);
    for(const i of [-1,1])for(const j of [-1,1])box(x+i*.19,0,z+j*.19,.071,.45,.070,'#745d48');
    box(x,.43,z,.51,.12,.51,'#819073');for(const i of [-1,1])box(x+i*.21,.47,z+.22,.065,.57,.06,'#74614c');box(x,.76,z+.22,.51,.24,.077,'#9b8c68');top=.94;break;}
  case 'bed':{const l=o.l||1.8,w=o.w||.98;
    shadeDisk(x,0,z,w*.75,l*.62,.48);box(x,.13,z,w,.18,l,'#795547');box(x,.30,z,w*.97,.16,l*.95,'#d8cfb2');
    box(x,.46,z+w*.16,w*.97,.077,l*.69,'#637a76');box(x,.46,z-l*.34,w*.78,.105,l*.24,'#ece1c4');box(x,.19,z-l*.50,w,.56,.09,'#8d6a50');
    top=.56;radius=.62;break;}
  case 'apple':{
    sphere(x,y+.115,z,.117,color('#db7652',lit),color('#8d2b25',lit),.96);
    stroke([x,y+.205,z],[x+.018,y+.252,z+.005],color('#644529',lit),.013);top=y+.16;radius=.15;break;}
  case 'water':case 'glass':{
    const full=typeof o.servings==='number'?o.servings/3:(o.volume??(o.contents===false?0:1));
    vessel(x,y,z,.055,.091,.23,'#b3c7bd',lit*.91);
    if(full>0)vessel(x,y+.018,z,.054,.087,.16*H(full,.22,1),'#54858a',lit*1.10);
    ring(x,y+.234,z,.093,'#cddfce');
    if(o.spilled)ring(x+.12,y+.008,z+.12,.21,'#94c2ae88');top=y+.14;radius=.16;break;}
  case 'cabinet':case 'storage':{
    const w=o.w||.9,l=o.l||.55,h=o.h||1.2;
    shadeDisk(x,0,z,w*.70,l*.77,.58);
    box(x,0,z,w,h,l,'#835f45');const front=z+l/2+.01;
    for(const i of [-1,1]){
      const off=o.open?.30:0;box(x+i*(w*.24+off),.08,front,w*.43,h-.12,.048,'#9a7354');
      box(x+i*(w*.12+off),h*.57,front+.035,.033,.122,.048,'#d9ad6d');
    }
    top=h*.68;radius=.49;break;}
  case 'computer': {
    const base=o.y??.77, sw=o.w??.49, hh=o.h??.35, zz=z+.055;
    box(x,base,z,.27,.035,.22,'#333b37');
    box(x,base+.04,z,.061,.10,.061,'#414c49');
    box(x,base+.125,z,sw,hh,.082,'#2a3838');
    const f=[[x-sw*.44,base+.155,zz],[x+sw*.44,base+.155,zz],[x+sw*.44,base+.125+hh*.91,zz],[x-sw*.44,base+.125+hh*.91,zz]];
    const active=callAnswered(), ringing=s.call?.phase==='ringing';
    poly(f,active?'#566f6f':ringing?'#b08661':'#152125','#7d8b81');
    if(active&&stream&&$('vid').readyState>=2&&(!eye||s.call.screenVisible))R.video($('vid'),[f[3],f[2],f[1],f[0]]);
    top=base+.32;radius=.27;break;
  }
  case 'mirror':{
    box(x,.05,z,.67,1.54,.105,'#736b58');const q=z+.065;
    poly([[x-.29,.13,q],[x+.29,.13,q],[x+.29,1.52,q],[x-.29,1.52,q]],'#6d8c8d','#9fb6ad');
    poly([[x-.27,.45,q+.004],[x-.27,.72,q+.004],[x+.28,1.33,q+.004],[x+.28,1.14,q+.004]],'#b9cfca2b');
    if(D(a,o)<1.5){const offset=H((a.x-x)*-.19,-.15,.15);sphere(x+offset,1.14,q+.03,.073,'#89a69a','#68847b');box(x+offset,.62,q+.025,.188,.40,.034,'#7f9c89');}
    top=.86;radius=.36;break;}
  case 'lamp':{
    shadeDisk(x,0,z,.45,.45,.36);box(x,0,z,.46,.097,.37,'#635745');
    const glow=s.room?.lamp!==false;
    box(x,.096,z,.052,1.24,.053,'#8a6d4d');vessel(x,1.24,z,.25,.145,.29,glow?'#e5c594':'#9d8b6e',glow?1.21:lit);
    if(glow&&!eye)R.glow(x,1.20,z,.85,'#efc78c35');
    top=1.37;break;}
  case 'bathroom':{
   poly([[x-.65,.014,z-.58],[x+.48,.014,z-.58],[x+.48,.014,z+.55],[x-.65,.014,z+.55]],color('#708c88',lit),color('#a5a9a0',lit));
   for(let m=-.53;m<.50;m+=.23)stroke([x-.65,.018,z+m],[x+.48,.018,z+m],color('#4c6b69',lit),.012);
   box(x+.34,0,z,.105,1.57,.93,'#676f63');
   box(x+.07,.14,z+.24,.38,.32,.51,'#c6c6b9');box(x+.07,.43,z+.19,.42,.055,.54,'#dddace');
   box(x+.07,.42,z-.095,.37,.35,.18,'#b5bbae');box(x+.07,.765,z-.095,.38,.045,.19,'#e6e7da');
   box(x-.31,0,z-.38,.32,.76,.23,'#677e75');box(x-.31,.75,z-.38,.42,.09,.26,'#d8dfce');
   top=1;break;}
  case 'book':box(x,y,z,.33,.057,.25,'#815c4c');box(x,y+.012,z+.016,.30,.036,.24,'#c6b698');box(x,y+.047,z,.334,.017,.25,'#8e5946');
   if(o.open){
    poly([[x-.14,y+.08,z-.1],[x+.18,y+.08,z-.1],[x+.18,y+.08,z+.12],[x-.14,y+.08,z+.12]],'#d0ba96','#998265');
    for(let m=0;m<Math.min(7,apartment(s).sketches);m++){
     const xx=x-.10+.035*m;
     stroke([xx,y+.083,z-.055],[xx+.022,y+.083,z+.02+Math.sin(m*1.7)*.033],'#514b3b',.009);
    }
   }top=y+.04;radius=.21;break;
  case 'door':box(x,.01,z,.99,1.88,.10,'#80654f');box(x,.06,z+.057,o.open?.34:.86,1.69,.071,'#9f8060');sphere(x+.32,.88,z+.11,.045,'#d8c191','#7e6960');top=1.04;radius=.5;break;
  case 'ball':sphere(x,y+.15,z,.15,'#d9955a','#864a37');shadeDisk(x,0,z,.17,.17,.38);top=y+.17;radius=.19;break;
  default:box(x,0,z,.25,.23,.25,'#968067');
  }
  if(eye)continue;const pt=P([x,top,z]);if(pt)frames.push({id,o,pt,r:Math.max(23,scale*radius*.84),R:Math.max(15,scale*radius*.76)});
 }
 shadeDisk(a.x,0,a.z,.49,.35,.68);
 // He stays drawn in every activity, washroom included; depth now decides what hides him.
 const lampObj=s.objects?.find(o=>o.kind==='lamp');
 R.setLighting({lit,day,lamp:lampObj?{x:lampObj.x,z:lampObj.z,on:s.room?.lamp!==false}:null});
 // Same pose as his touch: the sim's state, nothing smoothed or invented on the display side.
 if(model.state.ready)model.update(s,{eye:!!eye,talking:performance.now()<talkingUntil,time:performance.now()/1000});
 if(held){const o=s.objects.find(o=>o.id===held),grip=a.handPose?.contacts?.[0]?.point??a.handPose?.wrist??null;if(o)sphere(grip?.x??a.x+.24*Math.cos(a.yaw),grip?.y??.89,grip?.z??a.z+.24*Math.sin(a.yaw),Math.max(.035,(o.w??.11)*.52),o.kind==='apple'?'#d37353':'#94aba5',o.kind==='apple'?'#8d3626':'#557c7d');}
 // Spectator overlay from the inspector: the patches of his drawn surface that are in contact this tick.
 if(touchMarks&&touch&&!eye)for(const p of touch.lastPatches(s))R.mark(p.point[0],p.point[1],p.point[2],p.activeArm?9:6,p.surface==='floor'?'#e8dcc0aa':p.activeArm?'#ff9f4aff':'#ffd27aee');
 hit=frames;R.render();
 // Selection ring is a spectator overlay, drawn in screen space above the room.
 G.setTransform(size.pixel,0,0,size.pixel,0,0);G.clearRect(0,0,w,h);
 const chosenFrame=sel&&frames.find(f=>f.id===sel);
 if(chosenFrame){G.strokeStyle='#f0d6a8';G.lineWidth=1.6;G.beginPath();G.arc(chosenFrame.pt[0],chosenFrame.pt[1],chosenFrame.R,0,Math.PI*2);G.stroke();}
}
function xy(e){const r=W.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
W.addEventListener('pointerdown',e=>{if(pov)return;if(e.button>1&&!e.shiftKey)return;W.setPointerCapture(e.pointerId);const v=xy(e);if(!points.size){dragged=false;lastSeen=performance.now();}points.set(e.pointerId,{...v,pan:e.shiftKey||e.button===1});});
W.addEventListener('pointermove',e=>{
 const old=points.get(e.pointerId);if(!old)return;const v=xy(e);
 if(Math.hypot(v.x-old.x,v.y-old.y)>.8)dragged=true;
 if(points.size>1){
  const p=[...points].find(([k])=>k!==e.pointerId)[1];const d1=Math.hypot(p.x-old.x,p.y-old.y),d2=Math.hypot(p.x-v.x,p.y-v.y);
  camera.scale=H(camera.scale*Math.pow(d2/Math.max(d1,5),.88),.60,2.6);camera.panX+=(v.x-old.x)*.46;camera.panY+=(v.y-old.y)*.46;
 }else if(old.pan){manualPan();camera.panX+=v.x-old.x;camera.panY+=v.y-old.y;}
 else {camera.yaw=(camera.yaw+(v.x-old.x)*.009)%(2*Math.PI);camera.tilt=H(camera.tilt+(v.y-old.y)*.004,.32,1.13);}
 points.set(e.pointerId,{...v,pan:old.pan});
});
W.addEventListener('pointerup',e=>{
 const point=points.get(e.pointerId);points.delete(e.pointerId);if(dragged||!point||points.size||performance.now()-lastSeen>600)return;
 const [picked]=hit.map(v=>({...v,d:Math.hypot(v.pt[0]-point.x,v.pt[1]-point.y)})).filter(v=>v.d<v.r).sort((a,b)=>a.d-b.d);
 if(moveMode&&lookup){
  const where=lookup(point.x,point.y);worldMove(where);return;
 }
 sel=picked?.id??null;selection();
});
W.addEventListener('pointercancel',e=>points.delete(e.pointerId));
W.addEventListener('dblclick',e=>{if(pov)return;e.preventDefault();resetView();});
W.addEventListener('wheel',e=>{if(pov)return;e.preventDefault();camera.scale=H(camera.scale*Math.exp(-e.deltaY*.0017),.60,2.6);},{passive:false});
W.addEventListener('keydown',e=>{
 if(pov)return;
 if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-','=','0'].includes(e.key))return;e.preventDefault();
 if(e.key==='0')resetView();
 else if(e.key==='+'||e.key==='=')camera.scale=H(camera.scale*1.1,.60,2.6);
 else if(e.key==='-')camera.scale=H(camera.scale/1.1,.60,2.6);
 else if(e.shiftKey){manualPan();camera.panX+=e.key==='ArrowRight'?30:e.key==='ArrowLeft'?-30:0;camera.panY+=e.key==='ArrowDown'?30:e.key==='ArrowUp'?-30:0;}
 else{camera.yaw+=e.key==='ArrowRight'?.17:e.key==='ArrowLeft'?-.17:0;camera.tilt=H(camera.tilt+(e.key==='ArrowDown'?.08:e.key==='ArrowUp'?-.08:0),.32,1.13);}
});
let moveMode=false,spoken=false,stream=null,lastSignal=0,prevCam=null,localVoice=null,autonomousSeen=null,chat=[];
const capCanvas=document.createElement('canvas');capCanvas.width=32;capCanvas.height=24;const cap=capCanvas.getContext('2d',{willReadFrequently:true});
const status=$('status'), reply=$('reply');
function press(b,v){b.setAttribute('aria-pressed',String(v));}
function sayStatus(message){status.textContent=message;status.hidden=false;focusTime=performance.now()+4200;}
function makeButton(label,fn,parent){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;parent.append(b);return b;}
const bar=document.createElement('div');bar.className='selection controls';bar.hidden=true;$('room').append(bar);
const nameTag=document.createElement('span');bar.append(nameTag);
const move=makeButton('Move',()=>{moveMode=!moveMode;press(move,moveMode);nameTag.textContent=moveMode?'Tap a new spot in the room':s.objects.find(o=>o.id===sel)?.label??'Object';},bar);
makeButton('Dismiss',()=>{sel=null;selection();},bar).ariaLabel='Dismiss object controls';
function selection(){
 moveMode=false;press(move,false);
 const o=s.objects.find(o=>o.id===sel);
 bar.hidden=!o;if(!o)return;
 nameTag.textContent=o.label;
 move.disabled=o.movable===false||!['apple','water','ball'].includes(o.kind);
}
function worldMove(where){
 const r=interveneLife(s,'move',{id:sel,x:H(where.x,-3.80,3.80),z:H(where.z,-2.81,2.81)});
 if(r===false||r?.ok===false)sayStatus(r.message??'That object cannot be placed there.');
 selection();write();
}
W.tabIndex=0; W.setAttribute('aria-label','Room. Drag to orbit, shift-drag to pan, scroll or pinch to zoom. Keyboard arrows orbit; plus and minus zoom; 0 or double-click resets the view.');
const observer=document.createElement('div');observer.className='button-row';
for(const [name,event,arg] of [['Hide apple','hide'],['Make thirsty','thirsty'],['Restock water','restock',{id:'water'}],['Restock apple','restock',{id:'apple'}]]){
 makeButton(name,()=>{interveneLife(s,event,arg);write();},observer);
}
$('interventions').append(observer);
const modeButton=makeButton('Watch without controls',()=>setImmersive(!immersive),$('simControls'));
const returnButton=makeButton('Show controls',()=>setImmersive(false),$('room'));returnButton.className='reveal-controls';returnButton.hidden=true;
function setImmersive(on){immersive=on;document.body.classList.toggle('watch-only',on);returnButton.hidden=!on;if(on)setInspector(false);measureDock();}
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 if(inspectorOpen){setInspector(false);e.preventDefault();}
 else if(immersive){setImmersive(false);e.preventDefault();}
});
// Inspector: simulation readouts and test controls, closed by default.
let inspectorOpen=false;
function setInspector(on){
 if(on===inspectorOpen)return;
 inspectorOpen=on;$('inspector').hidden=!on;$('inspectorToggle').setAttribute('aria-expanded',String(on));
 document.body.classList.toggle('inspecting',on);
 if(on){inspect();$('inspectorClose').focus();}
 else if(!document.activeElement||document.activeElement===document.body||$('inspector').contains(document.activeElement))$('inspectorToggle').focus();
}
$('inspectorToggle').onclick=()=>setInspector(!inspectorOpen);
$('inspectorClose').onclick=()=>setInspector(false);
// Keep the room framed in the space between the top line and the call bar.
function measureDock(){
 const room=$('room').getBoundingClientRect(),dock=$('dock'),bar=dock.querySelector('.callbar');
 if(immersive){insets.top=24;insets.bottom=24;return;}
 const d=dock.getBoundingClientRect(),b=bar.getBoundingClientRect();
 document.documentElement.style.setProperty('--dock-h',Math.round(d.height)+'px');
 // Reserve the call bar and, during a call, the transcript; brief status lines may overlap the floor.
 const first=$('conversation').hidden?b:$('conversation').getBoundingClientRect();
 insets.bottom=Math.max(24,room.bottom-first.top+20);
 const tools=document.querySelector('.room-tools').getBoundingClientRect(),pres=$('presence').getBoundingClientRect();
 insets.top=Math.max(tools.bottom,pres.bottom)-room.top+10;
}
new ResizeObserver(measureDock).observe($('dock'));
addEventListener('resize',measureDock);
// What he is doing, in the words a visitor would use.
const doing={
 idle:['taking in the room','taking in the room'],washroom:['in the washroom','heading to the washroom'],
 eat:['eating the apple','going for the apple'],drink:['having a drink of water','going for his water'],
 sit:['sitting in the chair','heading for the chair'],sleep:['asleep','heading to bed'],
 read:['reading his notebook','going for his notebook'],sketch:['sketching in his notebook','going for his notebook'],
 roll:['rolling the ball','going for the ball'],switch:['at the lamp','heading for the lamp'],
 open:['opening the cabinet','heading for the cabinet'],close:['closing the cabinet','heading for the cabinet'],
 mirror:['looking in the mirror','heading for the mirror'],inspect:['looking over the {t}','heading for the {t}'],
 find:['looking for the {t}','looking for the {t}'],pickup:['picking up the {t}','going for the {t}'],
 carry:['carrying the {t}','carrying the {t}'],drop:['putting the {t} down','putting the {t} down'],
 restore:['putting the {t} back','putting the {t} back'],answer:['answering his computer','walking to his computer'],
};
const hands=new Set(['interact','grasp','withdraw']);
function nearComputer(){const c=s.objects?.find(o=>o.kind==='computer');return !!c&&Math.hypot(c.x-s.body.x,c.z-s.body.z)<1.4;}
function activityPhrase(){
 const a=s.action??{},b=s.body??{};
 const label=String(s.objects?.find(o=>o.id===a.target)?.label??a.target??'something').toLowerCase();
 let what;
 if(b.pose==='sleep')what='asleep';
 else if(callAnswered()&&a.kind==='idle'&&nearComputer())what='at his computer, on the call with you';
 else if(a.kind==='idle'&&b.pose==='sit')what='sitting in the chair';
 else if(doing[a.kind])what=doing[a.kind][hands.has(a.phase)||a.kind==='idle'?0:1].replace('{t}',label);
 else what='busy with '+String(a.kind??'something');
 return what;
}
function updatePresence(){
 const n=s.identity?.name,named=n&&n!=='Resident';
 setText($('presence'),(named?n+' is':'He’s')+' '+activityPhrase()+'.');
 const notes=[];
 if(paused&&!storageBlocked)notes.push('Paused.');
 if(storageBlocked)notes.push(saveState);
 if(!brainWeights&&brainStatus!=='Loading trained weights…')notes.push('His trained weights didn’t load, so he won’t choose things to do on his own.');
 const note=notes.join(' ');setText($('notice'),note);$('notice').hidden=!note;
}
// ---------- Mind: a constant local subconscious and model-written foreground thoughts ----------
const mind=createMind();
const live=('BroadcastChannel' in window)?new BroadcastChannel('room01-live'):null;
let lastLive=0,sub=null,subOwner=null,thoughts=[],lastThoughtAt=0,lastActionKey=null,lastCallPhase=null,trainText='';
const thinkPrev={},thoughtTopics=new Map();
const mindKey=(kind)=>'room01.'+kind+'.v1:'+String(s.identity?.id??'resident');
function loadJSON(k){try{return JSON.parse(localStorage.getItem(k)??'null');}catch{return null;}}
function saveJSON(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch{}}
// The subconscious belongs to this resident and persists across visits.
function mindFor(){
 if(subOwner!==s){
  subOwner=s;sub=createSubconscious(loadJSON(mindKey('subconscious')));
  thoughts=(loadJSON(mindKey('thoughts'))??[]).filter(t=>t&&typeof t.text==='string').slice(-20);
  lastActionKey=null;lastCallPhase=null;renderThought();
 }
 return sub;
}
function saveMind(){if(sub&&subOwner===s){saveJSON(mindKey('subconscious'),sub.state());saveJSON(mindKey('thoughts'),thoughts);}}
function situation(){
 const lamp=s.room?.lamp!==false,day=.5+.5*Math.sin(.92+(s.step??0)/10800*Math.PI*2),phase=s.call?.phase;
 return {doing:activityPhrase(),why:String(s.action?.why??''),body:bodyWords(s,thinkPrev),
  senses:sensoryDialogue.snapshot(s.step).map(e=>({...e})),
  surroundings:(lamp?'lamp on':'lamp off')+', '+(day>.6?'daylight in the window':day>.25?'dim light outside':'dark outside'),
  call:phase==='answered'?'on a video call with someone':phase==='ringing'?'his computer is ringing':'no call'};
}
// Each 0.1 s beat may call for a conscious thought: a new activity, a call change, something salient, or a long quiet.
function onFragment(f,now){
 renderTrain();
 const actKey=(s.action?.kind??'')+':'+(s.action?.target??''),phase=s.call?.phase??'';
 let trigger=null;
 if(lastActionKey!==null&&actKey!==lastActionKey)trigger='he has started: '+activityPhrase();
 else if(lastCallPhase!==null&&phase!==lastCallPhase)trigger=phase==='ringing'?'his computer started ringing':phase==='answered'?'he picked up a call':'the call ended';
 else if(lastActionKey===null)trigger='he is '+activityPhrase();
 else if(f.salience>=.75&&now-(thoughtTopics.get(f.key)??-1e9)>25000)trigger='his attention caught: '+f.text;
 else if(now-lastThoughtAt>40000)trigger='a quiet moment';
 lastActionKey=actKey;lastCallPhase=phase;
 if(!trigger||now-lastThoughtAt<6000||mind.status.state!=='ready')return;
 lastThoughtAt=now;thoughtTopics.set(f.key,now);
 const packet={...situation(),train:sub.recent(12),previous:thoughts.slice(-3).map(t=>t.text),trigger};
 void mind.think(packet).then(text=>{if(text&&subOwner===s)addThought(text);});
}
function addThought(text){
 thoughts.push({text,step:s.step,at:Date.now()});if(thoughts.length>20)thoughts.shift();
 renderThought();if(inspectorOpen)renderMindLog();
}
function renderThought(){
 const t=thoughts[thoughts.length-1];
 setText($('thought'),t?t.text:'');$('thought').hidden=!t;
}
// The train shows the last few fragments, oldest faintest. It is decorative for screen readers (aria-hidden).
function renderTrain(){
 const items=sub.recent(5),key=items.join('|');if(key===trainText)return;trainText=key;
 $('train').replaceChildren(...items.map((text,i)=>{const span=document.createElement('span');span.textContent=text;span.style.opacity=String(.35+.65*(i+1)/items.length);return span;}));
}
function renderMindLog(){
 setText($('mindStatus'),mind.status.detail);
 const ago=at=>{const sec=Math.max(0,Math.round((Date.now()-at)/1000));return sec<60?sec+' s ago':Math.round(sec/60)+' min ago';};
 $('thoughtLog').replaceChildren(...thoughts.slice(-10).reverse().map(t=>{const li=document.createElement('li');li.textContent=t.text+' ('+ago(t.at)+')';return li;}));
 if(sub)$('trainLog').replaceChildren(...sub.trace().slice(-30).reverse().map(t=>{const li=document.createElement('li');li.textContent=t.text;return li;}));
}
mind.onStatus(()=>{if(inspectorOpen)renderMindLog();});
void mind.check();setInterval(()=>{if(mind.status.state!=='ready')void mind.check();},30000);
$('pause').onclick=()=>{paused=!paused;press($('pause'),paused);$('pause').textContent=paused?'Resume':'Pause';write();};
$('reset').textContent='Start a new resident';
$('reset').onclick=()=>{
 if(!confirm('Start over? The existing save is kept as a backup on this browser.'))return;
 const fresh=newLife(),result=journal.reset(exportLife(fresh));if(!result.ok){sayStatus('Could not save a backup. Your current resident has not been replaced.');return;}
 broker.reset();s=fresh;chat=[];autonomousSeen=null;sel=null;storageBlocked=false;paused=false;saveState='Saved to this browser';selection();updateChat();syncCall();
};
makeButton('Forget call memories',()=>{if(confirm('Remove remembered information and recent turns from this resident’s calls?')){clearCallMemory(s);chat=[];updateChat();write();}},observer);
const Wd=$('mind'), dmg=Wd.getContext('2d');
const numbers=[['energy','Energy'],['hunger','Hunger'],['thirst','Thirst'],['fatigue','Fatigue']];
const physiology=document.createElement('p');$('bodyReadout').prepend(physiology);
const diagAxes=document.createElement('p'),diagPlans=document.createElement('p'),observersLine=document.createElement('p'),bodyLine=document.createElement('p');$('workspace').append(diagAxes,diagPlans,bodyLine,observersLine);
const respTest=makeButton('Reduce lung capacity',()=>{const p=bodySystems(s);p.lungCapacity=p.lungCapacity<.9?1:.39;press(respTest,p.lungCapacity<.9);write();},observer);
const keyMove=document.createElement('div');keyMove.className='button-row';
let chosen='apple';
const picker=document.createElement('select');picker.setAttribute('aria-label','Object to reposition');for(const [id,n] of [['apple','Apple'],['water','Water'],['ball','Ball']]){const o=s.objects.find(x=>x.id===id);if(!o||o.movable===false)continue;const x=document.createElement('option');x.value=id;x.textContent=n;picker.append(x);}
picker.onchange=()=>{chosen=picker.value;};keyMove.append(picker);
for(const [name,dx,dz] of [['Left',-.5,0],['Right',.5,0],['Nearer',0,.5],['Farther',0,-.5]]){
 makeButton(name,()=>{const ok=interveneLife(s,'move',{id:chosen,dx,dz});if(!ok)sayStatus('Cannot move that object there.');write();},keyMove);
}
{const label=document.createElement('p');label.className='sub';label.textContent='Move an object';$('interventions').append(label,keyMove);}
const streamLine=document.createElement('p');streamLine.id='sensoryStream';
const streamEvents=document.createElement('ol');streamEvents.id='sensoryEvents';
streamEvents.setAttribute('aria-label','Recent sensory events');
$('workspace').append(streamLine,streamEvents);
let priorStream='';

function inspect(){
 renderMindLog();
 const z=s.cognition??{}, m=z.world?.beliefs??{}, o=s.body??{};
 const row=numbers.map(([k,l])=>l+' '+(Number.isFinite(o[k])?Math.round(o[k]*100)+'%':'—')).join(' · ');
 const phy=bodySystems(s);
 const ap=apartment(s);
 $('apartmentVitals').textContent=`Bladder ${Math.round(ap.bladder*100)}% · Stress ${Math.round(ap.stress*100)}% · Boredom ${Math.round(ap.boredom*100)}% · Notebook sketches ${ap.sketches}`;
 physiology.textContent=row+' · Breathing '+Math.round(phy.breathRate)+'/min · Grip steadiness '+Math.round(phy.handStability*100)+'%';
 if(touch){
  const ps=touch.lastPatches(s),regions=[...new Set(ps.map(p=>p.region.replace(/\./g,' ')))];
  $('touchReadout').textContent=ps.length?'Touch: '+regions.slice(0,6).join(', ')+(regions.length>6?' and more':'')+` (${ps.length} of ${touch.fieldCount} receptor patches)`:'Touch: nothing in contact.';
 }
 const vis=s.call?.visual;
 observersLine.textContent=s.call?.phase==='answered'
 ? 'Screen line of sight: '+(vis?.visible?'visible (L '+(vis.left?'yes':'no')+' / R '+(vis.right?'yes':'no')+')':'occluded or outside gaze')
 : 'No active call. Camera and microphone unavailable to the resident.';
 bodyLine.textContent='Simulated oxygen '+Math.round(phy.oxygen*100)+'% · Arousal '+Math.round(phy.arousal*100)+'% · Gaze steadiness '+Math.round(phy.visualStability*100)+'%';
 $('worldStatus').textContent=saveState;
 const lm=s.learnedResident;
 if(lm?.last)$('brainDetail').textContent='Slot attention (body / vision / memory / feedback / acquired interests): '+lm.last.attention.map(a=>a.map(x=>Math.round(x*100)+'%').join(' / ')).join('  •  ');
 if(!$('workspace').open)return;
 $('action').textContent=s.action?.why??s.action?.kind??'Observing';
 const stream=sensoryStream?.read();
 const lastHeard=stream?.heard;
 if(lastHeard)bodyLine.textContent+=' · Heard: '+lastHeard.bearing+' ('+Math.round(lastHeard.confidence*100)+'% confidence)';
 if(stream){
  const age=sample=>sample?' at '+sample.tick+' ('+(stream.tick-sample.tick)+' ticks ago)':' waiting';
  streamLine.textContent='Sensory clock '+stream.tick+' · Sight'+age(stream.eyes)+' · Touch'+age(stream.touch)
   +' · Body'+age(stream.body?{tick:stream.body.address.N}:null)+' · Hearing: '+(lastHeard?lastHeard.bearing+age({tick:lastHeard.address.N}):'no recent sound');
  const label=JSON.stringify(stream.events);
  if(label!==priorStream){
   priorStream=label;streamEvents.replaceChildren(...[...stream.events].reverse().slice(0,6).map(row=>{
    const li=document.createElement('li');li.textContent=row.tick+' · '+row.channels.join(' + ')+(row.sound?' ('+row.sound+')':'');return li;
   }));
  }
 }else{streamLine.textContent='Waiting for body sensors.';streamEvents.replaceChildren();priorStream='';}
 const e=stream?.body;
 if(e?.limb||e?.efference){
  const motor=e.efference?.kind??'none',pose=e.limb?e.limb.side+' arm '+Math.round(e.limb.extension*100)+'% extended':'no joint estimate';
  bodyLine.textContent+=' · Command: '+motor+' · Felt pose: '+pose;
 }
 const pr=z.prediction, outcome=z.outcome;
 $('confidence').textContent='Prediction: '+((pr&&JSON.stringify(pr).slice(0,180))||'—');
 $('seen').textContent='Outcome: '+((outcome&&JSON.stringify(outcome).slice(0,180))||'—');
 $('slots').textContent='Remembered places: '+Object.keys(m).length+' · Identity '+String(s.identity?.id??'').slice(0,12);
 const sorted=cycles.slice().sort((a,b)=>a-b); const p95=sorted.length?sorted[Math.floor((sorted.length-1)*.95)].toFixed(2):'—';
 $('ticks').textContent='Step '+(s.tick??s.step??0)+' · step CPU p95 '+p95+' ms · missed 16.7 ms '+missed;
 const floor=s.events?.filter(e=>e.kind!=='speech').slice(0,3)??[];
 const a=z.awareness, notice=a?.focus??a?.history?.[0]??null;
 const label=notice?s.objects.find(x=>x.id===notice.object)?.label??notice.object:null;
 const attention=a?.focus?`Checking why the ${label?.toLowerCase()} looks displaced.`:
  notice?.result==='confirmed'?`Confirmed the ${label?.toLowerCase()} moved. Cause unknown.`:
  notice?.result==='unresolved'?`Lost sight of the ${label?.toLowerCase()} before confirming.`:null;
 $('verified').textContent=[attention,...floor.map(e=>e.text)].filter(Boolean).join('  •  ');
 const ws=z.workspace;
 diagAxes.textContent=ws?.axes?.map((label,i)=>label+': '+(Number.isFinite(ws.vector?.[i])?ws.vector[i].toFixed(2):'—')).join(' · ')??'';
 const plans=z.reflection?.candidates??[];
 diagPlans.textContent=plans.slice(0,3).map(a=>a.kind??a.action??'Alternative').join(' / ')||'No alternate plans on this step.';
 const w=Wd.clientWidth,h=Wd.clientHeight;if(!w||!h)return;
 if(Wd.width!==w||Wd.height!==h){Wd.width=w;Wd.height=h;}dmg.fillStyle='#161f20';dmg.fillRect(0,0,w,h);
 const p=(x,z,y=0)=>[w*.5+(x*.88-z*.49)*w/12.8,h*.53+(x*.49+z*.88)*h/9.4-y*h*.19];
 function path(points){dmg.beginPath();points.forEach((x,i)=>i?dmg.lineTo(...x):dmg.moveTo(...x));}
 dmg.strokeStyle='#6b807855';
 for(let x=-4;x<=4;x++){path([p(x,-3),p(x,3)]);dmg.stroke();}
 for(let z=-3;z<=3;z++){path([p(-4,z),p(4,z)]);dmg.stroke();}
 const nav=(s.nav?.targets?.slice(s.nav.i??0)??[]).filter(q=>Number.isFinite(q.x)&&Number.isFinite(q.z)).slice(0,10);
 if(nav.length){dmg.strokeStyle='#d1ba92';dmg.setLineDash([3,4]);path([p(o.x,o.z),...nav.map(q=>p(q.x,q.z))]);dmg.stroke();dmg.setLineDash([]);}
 for(const [id,f] of Object.entries(m)){
  if(!Number.isFinite(f.x)||!Number.isFinite(f.z))continue;
  const [q,r]=p(f.x,f.z,f.y??0), ground=p(f.x,f.z);dmg.strokeStyle='#a3c4b4';dmg.fillStyle='#b8c2ac';path([ground,[q,r]]);dmg.stroke();dmg.beginPath();dmg.arc(q,r,4,0,Math.PI*2);if(f.status!=='observed'||f.stale||f.currentlyVisible===false)dmg.stroke();else dmg.fill();dmg.font='11px system-ui';dmg.fillText(id,q+6,r-3);
 }
 if(Number.isFinite(o.x)&&Number.isFinite(o.z)){const [x,y]=p(o.x,o.z);dmg.fillStyle='#e1bc81';dmg.beginPath();dmg.arc(x,y,5,0,Math.PI*2);dmg.fill();}
}
let talkingUntil=0, callRenderPhase=null, touchMarks=false;
$('touchMarks').onclick=()=>{touchMarks=!touchMarks;$('touchMarks').setAttribute('aria-pressed',String(touchMarks));};
function updateChat(){
 const h=$('chatLog');h.replaceChildren(...chat.slice(-6).map(e=>{
  const li=document.createElement('li'),who=document.createElement('span');
  who.className='who '+(e.from==='You'?'you':'them');who.textContent=e.from;li.append(who,' ',e.text);return li;
 }));h.scrollTop=h.scrollHeight;
}
function audio(text){
 if(!spoken||!callAnswered()||!window.speechSynthesis)return;
 const v=speechSynthesis.getVoices().find(v=>v.lang.startsWith('en')&&v.localService);
 if(!v){$('sensorNote').textContent='No local English text-to-speech voice was available.';return;}
 const u=new SpeechSynthesisUtterance(text);u.voice=v;u.rate=.88;
 u.onstart=()=>{talkingUntil=performance.now()+6500;};u.onend=()=>{talkingUntil=0;};
 speechSynthesis.speak(u);
}
function respond(text,announce=false){
 const str=String(text??'').trim().slice(0,450);if(!str)return;
 talkingUntil=Math.max(talkingUntil,performance.now()+Math.min(6000,600+str.length*55));
 chat.push({from:s.identity?.name??'Resident',text:str});if(callAnswered())rememberTurn(s,'resident',str);reply.textContent=str;updateChat();audio(str);
 if(announce&&$('conversation').hidden)sayStatus(str);
}
let brokerCall=null,boundCallId=null,engineLink=null,lastOutcomeTick=-1;
const broker=createPlanBroker({
 isCallCurrent:token=>callAnswered()&&token===brokerCall&&s.call.id===boundCallId,
 validateProposal:p=>p.kind==='stop'||s.objects.some(o=>o.id===p.target),
 applyProposal:(p,c)=>{
  const kind=p.kind==='release'?'drop':p.kind==='hold'?'pickup':p.kind;
  const payload={kind,target:p.target,source:'call',callId:s.call.id,requestId:c.inputId,...(kind==='switch'?{on:p.setting==='on'}:{})};
  const r=lifeAPI.requestLifePlan(s,payload);
  if(r.text)respond(r.text);
  if(r.ok)engineLink={token:c.plan,serial:r.serial,call:s.call.id};
  return r.ok===true||r.deferred===true;
 },
 onInvalidate:({plan})=>{
  if(engineLink?.token!==plan)return;
  if(s.plan?.serial===engineLink.serial&&callAnswered()&&s.call.id===engineLink.call)lifeAPI.requestLifePlan(s,{kind:'stop',source:'call',callId:s.call.id});
  engineLink=null;
 },
 onReply:line=>respond(line),
 onUnavailable:()=>respond('I lost that part of the call. I’m still here.'),
});
function chooseLocal(resolved,raw){
 if(resolved.kind==='pickup')return {kind:'pickup',target:resolved.target,setting:null};
 const t=raw.toLowerCase().replace(/^(?:(?:please|can you|could you|would you|will you)\s+)+/,'');
 for(const [re,kind,target] of [
  [/^(stop|cancel|wait)\b/,'stop',null],[/^(drop|release|put down|set down|let go)\b/,'release',s.custody?.holding?.object],
  [/^(eat|bite)\b.*\bapple\b/,'eat','apple'],[/^(drink|sip)\b.*\b(water|glass)\b/,'drink','water'],
  [/^(sit|take a seat)\b/,'sit','chair'],[/^(sleep|lie down|go to bed)\b/,'sleep','bed'],
  [/^(turn|switch)\b.*\b(lamp|light)\b/,'switch','lamp'],[/^open\b.*\bcabinet\b/,'open','cabinet'],
  [/^(close|shut)\b.*\bcabinet\b/,'close','cabinet'],[/^(look|inspect)\b.*\bmirror\b/,'mirror','mirror'],
  [/^read\b.*\b(book|notebook)\b/,'read','book'],[/^roll\b.*\bball\b/,'roll','ball'],
  [/^(find|search for|look for)\b.*\b(apples?|water|glass)\b/,'find',/apple/.test(t)?'apple':'water'],
 ]){
  if(re.test(t)&&(kind==='stop'||target))return {kind,target,setting:kind==='switch'?(/\boff\b/.test(t)?'off':'on'):null};
 }
 return null;
}
function talk(text,source='caller-text'){
 text=String(text??'').trim().slice(0,500);if(!text)return;if(!callAnswered()||!brokerCall){sayStatus('Call the resident first.');return;}
 chat.push({from:'You',text});updateChat();
 const resolved=resolveCallTurn(s,text),ctx=contextFor(s,text);
 rememberTurn(s,'caller',text);
 mindFor().hearCaller(text);
 // Add the incoming words to the answered call without passing them to a world-action interpreter.
 const heard=lifeAPI.deliverCallText(s,text);
 if(!heard.ok)return;
 if(isPlanInterruption(text))s.call.suggestion=null;
 if(isPlanInterruption(text)&&!/^(?:please\s+)?(?:stop|cancel|wait)\b/i.test(text))broker.interruptPlan(brokerCall);
 const p=chooseLocal(resolved,text),held=s.custody?.holding?.object;
 const drop=/^(?:please\s+)?(?:put|set)\s+(?:it|that object)\s+down[.!?]*$/i.test(text)&&held?{kind:'release',target:held,setting:null}:null;
 const proposal=['clarify','observation'].includes(resolved.kind)?null:p??drop;
 const bounded=resolved.kind==='pickup'&&proposal?resolved.request:drop?'put down the '+held:text;
 // Until secure model activation, the router remains honestly local and bounded.
 const replyText=resolved.reply??(/\b(remember|recall|last time)\b/i.test(text)&&ctx.memories.length
  ? 'I remember '+ctx.memories[0].text : heard.text);
 const inputId=broker.nextInputId(brokerCall);
 const sensoryQuestion=(/[?]|^(?:where|what|do|can|how|did)\b/i.test(text))&&
  /\b(?:see|visible|look|shape|hear|heard|hearing|noise|sound|footsteps?|touch|pressure|feel|hurt|forearm|finger|heel|breath|thirst|thirsty|fatigue|hunger|hungry|tired)\b/i.test(text);
 const callerDialogue=sensoryDialogue,turnTick=s.step;
 const queued=broker.submit({call:brokerCall,inputId,source,text:bounded,resolve:async()=>{
  if(proposal)return {proposal};
  // Clarifications and refusals stay with the local resolver; everything else is written by the model
  // from what he senses and remembers, with the old local replies as the fallback.
  if(resolved.reply)return {reply:resolved.reply};
  const live=await mind.reply({...situation(),heard:text,turns:ctx.recent,memories:ctx.memories.map(m=>({id:m.id,text:m.text}))});
  if(live?.reply)return {reply:live.reply};
  if(sensoryQuestion)return {reply:(await callerDialogue.reply(text,{tick:Math.max(turnTick,s.step)})).text};
  return {reply:replyText};
 }});
 void queued.done.then(r=>{if(r.status==='proposal-rejected'&&callAnswered()&&r.plan?.callId===brokerCall?.id)respond('I couldn’t safely interpret that action.');});
 write();
}
function callAnswered(){return s.call?.phase==='answered';}
const phone=$('call');
let userEnded=false;
phone.onclick=()=>{
 const phase=s.call?.phase;
 if(phase==='ringing'||phase==='answered'){userEnded=true;interveneLife(s,'hangup');stopCam();dictation.stop();}
 else{interveneLife(s,'ring');}
 syncCall();write();
};
const endedMode=mode=>mode!=='answered';
const him=()=>{const n=s.identity?.name;return n&&n!=='Resident'?n:'him';};
function setText(el,text){if(el.textContent!==text)el.textContent=text;}
function callWords(mode){
 const a=s.action??{};
 if(mode==='ringing'){
  const detail=a.kind==='answer'?'He heard it and is walking over.':s.body?.pose==='sleep'?'He’s asleep and may not get up.':
   ['interact','grasp','withdraw'].includes(a.phase)?'He’ll come once he’s finished what he’s doing.':'It rings for about 30 seconds.';
  return ['Ringing his computer',detail];
 }
 if(mode==='answered'){
  const sec=Math.max(0,Math.floor(((s.step??0)-(s.call.answeredAt??s.step??0))/60));
  return ['On a call with '+him(),Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')];
 }
 return ['Not on a call','His computer is on the desk. He walks over when it rings.'];
}
function syncCall(){
 const mode=s.call?.phase??'ended', answered=mode==='answered', ringing=mode==='ringing';
 if(mode!==callRenderPhase){
  const was=callRenderPhase;callRenderPhase=mode;
  if(endedMode(mode)&&brokerCall){broker.endCall(brokerCall);brokerCall=null;boundCallId=null;}
  const focusLine=answered&&document.activeElement===phone&&matchMedia('(pointer: fine)').matches;
  if(answered){boundCallId=s.call.id;brokerCall=broker.beginCall();}
  if(!answered){stopCam();dictation.stop();}
  if(was==='ringing'&&!answered&&!userEnded)sayStatus('He didn’t get to the computer in time.');
  else if(was==='answered'&&!userEnded)sayStatus('The call ended.');
  userEnded=false;
  document.body.dataset.call=answered?'answered':ringing?'ringing':'idle';
  $('conversation').hidden=!answered;$('callDevices').hidden=!answered;$('sensorNote').hidden=!answered;
  // A keyboard or mouse caller who just placed the call can start typing; phones keep the keyboard closed.
  if(focusLine){$('line').disabled=false;$('line').focus({preventScroll:true});}
  measureDock();
 }
 const [line,detail]=callWords(mode);
 setText($('callState'),line);setText($('callDetail'),detail);
 setText(phone,ringing?'Cancel call':answered?'End call':'Call '+him());
 $('line').disabled=!answered;$('send').disabled=!answered;
 $('camera').disabled=!answered;$('microphone').disabled=!answered;
}
$('talk').onsubmit=e=>{e.preventDefault();talk($('line').value);$('line').value='';};
$('speak').onclick=()=>{spoken=!spoken;press($('speak'),spoken);if(!spoken)window.speechSynthesis?.cancel();};
$('sensorNote').textContent='Mic and camera stay off until you turn them on. Your video stays in this browser; dictation may use your browser’s speech service.';
function stopCam(){for(const t of stream?.getTracks()??[])t.stop();stream=null;prevCam=null;$('vid').srcObject=null;$('selfView').hidden=true;measureDock();press($('camera'),false);}
let cameraPending=false;
$('camera').onclick=async()=>{
 if(stream){stopCam();return;}if(!callAnswered()||cameraPending)return;cameraPending=true;
 try{
  stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});if(!callAnswered()){stopCam();return;}
  for(const t of stream.getTracks())t.addEventListener('ended',stopCam,{once:true});
  $('vid').srcObject=stream;$('selfView').hidden=false;press($('camera'),true);
 }catch{sayStatus('Camera permission was denied, or this browser cannot use a camera.');}finally{cameraPending=false;}
};
const dictation=createDictation({
 Recognition:window.SpeechRecognition??window.webkitSpeechRecognition,
 activeCall:()=>callAnswered()?s.call.id:null,
 say:sayStatus,listen:value=>press($('microphone'),value),
 receive:line=>talk(line,'caller-mic'),
 fallback:message=>{
  const iphone=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.maxTouchPoints>1;
  const instruction=iphone?'Tap the microphone on your keyboard, then Send.':'Use your device’s keyboard dictation or type, then Send.';
  $('sensorNote').textContent=message+' '+instruction;
  sayStatus(message+' '+instruction);$('line').focus();
 }
});
$('microphone').onclick=()=>dictation.start();
addEventListener('pagehide',()=>{stopCam();dictation.stop();window.speechSynthesis?.cancel();});
function feedCamera(){
 const v=$('vid');if(!stream||v.readyState<2)return;cap.drawImage(v,0,0,32,24);const px=cap.getImageData(0,0,32,24).data,lum=new Uint8Array(768);let delta=0,bright=0;
 for(let i=0;i<768;i++){lum[i]=(px[i*4]+px[i*4+1]+px[i*4+2])/3;bright+=lum[i];if(prevCam)delta+=Math.abs(lum[i]-prevCam[i]);}
 prevCam=lum;if(callAnswered())interveneLife(s,'call-signal',{motion:delta/195840,brightness:bright/195840,video:true});
}
function frame(now){
 if(!document.hidden&&!paused){accumulator=Math.min(84,accumulator+Math.min(84,now-previous));
  while(accumulator>=1000/60){const t=performance.now();tickBrain(s,brainWeights);stepLife(s,1,sensorOptions);const elapsed=performance.now()-t;cycles.push(elapsed);if(cycles.length>180)cycles.shift();if(elapsed>1000/60)missed++;accumulator-=1000/60;}
  const fragment=mindFor().tick(s);if(fragment)onFragment(fragment,now);
 }else accumulator=0;
 if(live&&now-lastLive>100){lastLive=now;try{live.postMessage({step:s.step,body:s.body,room:s.room,objects:s.objects});}catch{}}
 previous=now;
 if(now-lastDraw>1000/36){draw();lastDraw=now;}
 if(now-lastUI>250){
  const lm=s.learnedResident;
  $('brainMode').textContent=brainStatus+(lm?.last?` · ${lm.last.kind}${lm.last.accepted?'':' (not feasible)'}`:'');
  if(inspectorOpen)inspect();
  updatePresence();
  if(!status.hidden&&now>focusTime)status.hidden=true;
  syncCall();
  const outcome=s.cognition?.outcome;
  if(engineLink&&outcome?.serial===engineLink.serial&&outcome.tick!==lastOutcomeTick){
   lastOutcomeTick=outcome.tick;const token=engineLink.token;engineLink=null;
   broker.completePlan(token,()=>{if(outcome.reason){respond(outcome.reason);if(outcome.target)noteKnownToCaller(s,outcome.target,'outcome:'+outcome.serial+':'+outcome.tick);}return true;});
  }
  const ev=s.speech?{t:s.speech.tick,text:s.speech.text}:s.events?.find(e=>e.kind==='speech'||e.kind==='speak'||e.kind==='communicate');
  if(ev){const k=ev.t+'|'+ev.text;if(k!==autonomousSeen){autonomousSeen=k;if(callAnswered()&&now-lastSeen>1600)respond(ev.text,true);}}
  lastUI=now;
 }
 if(now-lastSignal>250){lastSignal=now;feedCamera();}
 if(now-lastSave>1700&&!document.hidden){lastSave=now;write();}
 requestAnimationFrame(frame);
}
autonomousSeen=(s.events??[]).filter(e=>['speech','speak','communicate'].includes(e.kind)).map(e=>e.t+'|'+e.text)[0]??null;
// Test hook, only with ?debug in the address: lets scripted checks read state and request plans.
if(new URLSearchParams(location.search).has('debug'))window.__room01={get s(){return s;},load:x=>{s=x;},plan:p=>lifeAPI.requestLifePlan(s,{source:'workspace',...p}),model,get touch(){return touch;},life:lifeAPI};
syncCall();write();requestAnimationFrame(frame);
