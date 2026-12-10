import {beginReachTrial} from './reach-trial.mjs';
import {handFrame,handMesh} from './articulated-hand.mjs';
import {createTouchBody} from './body-touch.mjs';
import {useTouchBody} from './body-nerves.mjs';
const $=id=>document.getElementById(id);
let weights, timer=null, learned=null;
const draw=(canvas,a)=>{
 const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
 c.clearRect(0,0,w,h);
 const proj=p=>[w*.50+p.z*97+(p.x-.95)*14,h*.83-p.y*105];
 const go=(p,q,col,th)=>{c.beginPath();c.moveTo(...proj(p));c.lineTo(...proj(q));c.strokeStyle=col;c.lineWidth=th;c.lineCap='round';c.stroke();};
 const obj=(x,y,z)=>({x,y,z});
 const b=a.body,t=a.table,o=a.water,p=b.handPose;
 go(obj(0,0,-2.6),obj(0,0,2.6),'#4c5962',2);
 go(obj(t.x,t.h,t.z-t.l/2),obj(t.x,t.h,t.z+t.l/2),'#a38663',12);
 for(const k of [-1,1])go(obj(t.x,0,t.z+k*t.l*.42),obj(t.x,t.h,t.z+k*t.l*.42),'#7c6650',8);
 go(obj(o.x,o.y??.76,o.z),obj(o.x,(o.y??.76)+.12,o.z),'#70baca',9);
 const d=obj(b.x,(b.y??0)+(b.stance==='crouch'?.68:1.05),b.z);
 go(obj(b.x,b.y??0,b.z),d,'#6d8e80',13);
 const [x,y]=proj({...d,y:d.y+.14});c.beginPath();c.arc(x,y,14,0,Math.PI*2);c.fillStyle='#85aa96';c.fill();
 if(p){
  if(p.shoulder&&p.elbow)go(p.shoulder,p.elbow,'#8db69e',8);
  if(p.elbow&&p.wrist)go(p.elbow,p.wrist,a.forearm.length?'#ffb777':'#a4d2b3',7);
  if(p.ok&&p.wrist){const m=handMesh(handFrame(b,p.side));for(const [k,v] of Object.entries(m.receptors)){
   if(!k.endsWith('.tip'))continue;
   const [x,y,z]=m.vertices[v];go(p.wrist,{x,y,z},'#b5decc',2);
  }}
 }
 c.font='16px system-ui';c.fillStyle='#c1dae2';c.fillText('Tick '+a.tick,20,26);
};
const bodyText=a=>{
 const e=a.estimate;
 return 'Command: '+(e?.efference?.kind??'none')+' · Joint estimate: '+(e?.limb?Math.round(e.limb.extension*100)+'% extension':'not confirmed');
};
const text=a=>{
 if(a.done)return a.result?'Drank water. '+(a.adjustment?'Adjusted after feeling pressure.':'No new pressure-triggered adjustment.'):'Did not finish the drink.';
 if(a.adjustment)return 'Felt forearm pressure at tick '+a.adjustment.tick+' and adjusted the reach.';
 if(a.forearm.length)return 'Forearm pressure detected.';
 return a.body.handPose?.phase==='approach'?'Reaching…':'Moving toward the water…';
};
function start(reuse=false){
 if(!weights)return;clearInterval(timer);
 const on=beginReachTrial(weights,{memory:reuse?learned:null}),off=beginReachTrial(weights,{muteForearm:true});
 $('again').disabled=true;$('run').disabled=true;$('status').textContent=reuse?'Replaying with the learned movement on the left.':'Running the paired reach.';
 timer=setInterval(()=>{
  let a,b;for(let i=0;i<2;i++){a=on.step();b=off.step();}
  draw($('onModel'),a);draw($('offModel'),b);$('onSense').textContent=bodyText(a);$('offSense').textContent=bodyText(b);$('onInfo').textContent=text(a);$('offInfo').textContent=text(b);
  if(a.done&&b.done){
   clearInterval(timer);learned=a.memory;$('again').disabled=!learned;$('run').disabled=false;
   $('status').textContent='Both runs finished. '+(learned?'The resident can reuse the movement adjustment on the next reach.':'No movement adjustment was stored.');
  }
 },33);
}
$('run').onclick=()=>start();$('again').onclick=()=>start(true);
try{
 const r=await fetch('./checkpoint.json');if(!r.ok)throw Error('Controller unavailable');weights=await r.json();
 // His forearm feels the table with the same body the room page draws.
 const g=await fetch('./models/resident.glb');if(!g.ok)throw Error('Body unavailable');useTouchBody(createTouchBody(await g.arrayBuffer()));
 $('run').disabled=false;$('status').textContent='Ready. This test uses no model API.';
 const base=beginReachTrial(weights).read();draw($('onModel'),base);draw($('offModel'),base);
}catch{$('status').textContent='The resident controller or his body did not load. Reload this page to try again.';}
