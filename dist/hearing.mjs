import {captureBinaural,generateTransient,analyzeBinaural} from './room-hearing.mjs';
import {Interior} from './perception.mjs';
const $=id=>document.getElementById(id);
const mind=new Interior(),tap=generateTransient('tap',279);
let tick=0,context=null,playing=null;
function trace(canvas,x){
 const c=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
 c.clearRect(0,0,W,H);
 c.strokeStyle='#395562';c.beginPath();c.moveTo(0,H/2);c.lineTo(W,H/2);c.stroke();
 c.strokeStyle='#7addd4';c.lineWidth=1.5;c.beginPath();
 for(let i=0;i<W;i++){
  const a=Math.floor(i*x.length/W),b=Math.max(a+1,Math.floor((i+1)*x.length/W));
  let low=0,high=0;
  for(let j=a;j<b;j++){low=Math.min(low,x[j]);high=Math.max(high,x[j]);}
  c.moveTo(i,H*.5-high*H*1.55);c.lineTo(i,H*.5-low*H*1.55);
 }
 c.stroke();
}
async function play(frame){
 if(!$('monitor').checked)return;
 const C=globalThis.AudioContext??globalThis.webkitAudioContext;
 if(!C)return;
 context??=new C();
 if(context.state==='suspended')await context.resume();
 if(playing){try{playing.stop();}catch{}}
 const b=context.createBuffer(2,frame.left.length,frame.sampleRate);
 b.copyToChannel(frame.left,0);b.copyToChannel(frame.right,1);
 const node=context.createBufferSource(),gain=context.createGain();
 node.buffer=b;gain.gain.value=.52;node.connect(gain).connect(context.destination);node.start();playing=node;
}
function run(side,blocked=false){
 const world={step:++tick,body:{x:0,y:0,z:0,yaw:0,headYaw:0,pose:'idle'},objects:blocked?
  [{id:'temporary-acoustic-barrier',kind:'cabinet',x:.94,z:.65,w:.35,l:1.24,h:2.4,y:0,solid:true,available:true,visible:true,open:false}]:[]};
 const source={position:{x:1.86,y:1.45,z:1.29*side},samples:tap,gain:.88};
 const frame=captureBinaural(world,[source]);
 const estimate=analyzeBinaural(frame);
 const cell=mind.hear(estimate,tick);
 trace($('left'),frame.left);trace($('right'),frame.right);
 $('estimate').textContent=cell?('He hears something '+(cell.bearing==='left'?'to his left':cell.bearing==='right'?'to his right':cell.bearing==='near-center'?'near center':'but the direction is unclear')+
   ' · received level '+Math.round(cell.level*100)+'% · '+Math.round(cell.confidence*100)+'% direction confidence'+(cell.tone==='dull'?' · muffled':'')+'.'):'No reliable sound reached him.';
 void play(frame).catch(()=>{});
}
$('leftTap').onclick=()=>run(-1);
$('rightTap').onclick=()=>run(1);
$('blockedTap').onclick=()=>run(1,true);
$('monitor').onchange=()=>{if(!$('monitor').checked&&playing){try{playing.stop();}catch{}}};
