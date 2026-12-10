import {newLife} from './life.mjs';
import {BinocularRetina,EyeViewRenderer} from './binocular-retina.mjs';
import {decodeBinocular} from './retina-decoder.mjs';

const world=newLife({id:'room-optics-demo',createdAt:'2026-12-09T00:00:00Z'});
const retina=new BinocularRetina();
Object.assign(world.body,{x:.80,y:0,z:.04,yaw:-Math.PI/2,headYaw:0,headPitch:-.52,pose:'idle'});
const $=id=>document.getElementById(id);
const address=(s,fallback)=>s.trim()===''?fallback:Math.max(0,Math.min(4095,Math.round(Number(s))||0));
let settle=null,cache=null, framePending=false, inFlight=false,waiting=null, active=null, seq=0, fallback=null, worker=null;
function paint(view,fixation){
 const mode=$('mode').value;
 for(const [key,group,side] of [['left',view.overview,'left'],['right',view.overview,'right'],['leftFine',view.fovea,'left'],['rightFine',view.fovea,'right']]){
  const origin=group[side],canvas=$(key);
  if(canvas.width!==group.width||canvas.height!==group.height){canvas.width=group.width;canvas.height=group.height;}
  const ctx=canvas.getContext('2d'),out=ctx.createImageData(group.width,group.height);
  for(let i=0;i<origin.depthCm.length;i++){
   const j=i*4,depth=origin.depthCm[i],alpha=origin.rgba[j+3];
   const band=depth?Math.max(30,235-depth*.32):0,v=mode==='alpha'?alpha:band;
   if(mode==='color'){
    out.data[j]=origin.rgba[j];out.data[j+1]=origin.rgba[j+1];out.data[j+2]=origin.rgba[j+2];
   }else{
    out.data[j]=mode==='range'?.7*v:v;out.data[j+1]=mode==='range'?.9*v:v;out.data[j+2]=v;
   }
   out.data[j+3]=255;
  }
  ctx.putImageData(out,0,0);
  if(group===view.overview){
   const x=(fixation.x+.5)*group.width/view.width,y=(fixation.y+.5)*group.height/view.height,len=Math.max(5,group.width/48);
   ctx.fillStyle='#6be5f7';ctx.fillRect(x-len/2,y,len,Math.max(1,len/7));ctx.fillRect(x,y-len/2,Math.max(1,len/7),len);
  }
 }
 const decoded=decodeBinocular(retina.capture(world,{fixation}));
 $('readout').textContent=(view.mode==='still'?'Sharp view: ':'Quick view: ')+view.overview.width+' × '+view.overview.height+' rays per eye. Native detail starts at column '+view.fovea.x+', row '+view.fovea.y+'. '+decoded.filter(p=>p.visible).length+' selected rays returned evidence.';
}
function complete(data){
 const job=active;
 inFlight=false;active=null;
 if(job&&data.serial===seq&&!data.error){
  cache={view:data.view,fixation:job.fixation};paint(cache.view,cache.fixation);
 }
 dispatch();
}
function fallbackRender(){
 worker?.terminate();worker=null;fallback??=new EyeViewRenderer();
 if(active&&!waiting)waiting=active;
 active=null;inFlight=false;dispatch();
}
try{
 worker=new Worker(new URL('./eye-view-worker.mjs',import.meta.url),{type:'module'});
 worker.onmessage=e=>{if(e.data.error)fallbackRender();else complete(e.data);};
 worker.onerror=fallbackRender;
}catch{worker=null;}
function dispatch(){
 if(inFlight||!waiting)return;
 const job=active=waiting;waiting=null;inFlight=true;
 if(worker)worker.postMessage(job);
 else{
  fallback??=new EyeViewRenderer();
  const view=fallback.capture(job.world,{fixation:job.fixation,mode:'moving'});
  complete({serial:job.serial,view});
 }
}
function request(quality){
 const fixation={x:address($('addressX').value,2048),y:address($('addressY').value,2048)};
 if(!isLive()){world.step++;world.body.headYaw=Number($('gaze').value)*Math.PI/180;}
 const data={body:{...world.body},room:{...world.room},objects:world.objects.map(o=>({...o})),step:world.step};
 waiting={world:data,fixation,quality,serial:++seq};dispatch();
}
function schedule(){
 clearTimeout(settle);
 if(!framePending){framePending=true;requestAnimationFrame(()=>{framePending=false;request('moving');});}
 settle=setTimeout(()=>request('still'),155);
}
$('addressX').addEventListener('change',schedule);$('addressY').addEventListener('change',schedule);
for(const key of ['left','right'])$(key).addEventListener('click',evt=>{
 const rect=$(key).getBoundingClientRect();
 $('addressX').value=address(String(4096*(evt.clientX-rect.left)/rect.width),2048);
 $('addressY').value=address(String(4096*(evt.clientY-rect.top)/rect.height),2048);
 schedule();
});
$('gaze').addEventListener('input',schedule);
$('mode').addEventListener('change',()=>{if(cache)paint(cache.view,cache.fixation);});
$('lamp').addEventListener('click',()=>{world.room.lamp=!world.room.lamp;$('lamp').textContent=world.room.lamp?'Lamp on':'Lamp off';$('lamp').setAttribute('aria-pressed',String(world.room.lamp));schedule();});
// Live mode: the Room 01 tab broadcasts the resident's body, room and objects ten times a second.
// While it does, these retinas see exactly what he faces; the demo controls step aside.
let liveAt=-1e9,lastLiveRender=0,stillTimer=null,wasLive=null;
function isLive(){return performance.now()-liveAt<1500;}
function liveStatus(){
 const on=isLive();
 if(on===wasLive)return;wasLive=on;
 $('live').textContent=on?'Live: following the resident in the Room 01 tab.':'Not live. Open Room 01 in another tab and these eyes follow him; until then this is a fixed test view.';
 $('gaze').disabled=on;$('lamp').disabled=on;
}
if('BroadcastChannel' in window){
 const channel=new BroadcastChannel('room01-live');
 channel.onmessage=e=>{
  const m=e.data;if(!m||typeof m!=='object'||!m.body||!Array.isArray(m.objects))return;
  world.body={...m.body};world.room={...m.room};world.objects=m.objects;world.step=m.step;
  liveAt=performance.now();liveStatus();
  $('gaze').value=String(Math.round((world.body.headYaw??0)*180/Math.PI));
  $('lamp').textContent=world.room.lamp===false?'Lamp off':'Lamp on';$('lamp').setAttribute('aria-pressed',String(world.room.lamp!==false));
  const now=performance.now();
  if(now-lastLiveRender>120){lastLiveRender=now;request('moving');}
  clearTimeout(stillTimer);stillTimer=setTimeout(()=>{if(isLive())request('still');},450);
 };
}
setInterval(liveStatus,500);liveStatus();
schedule();
