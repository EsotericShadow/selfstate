// Room 01 hearing: simulator-side sound propagation, then a waveform-only
// perception decoder. This uses approximate anatomy/acoustics, not an HRTF,
// room impulse-response measurement, microphone, or semantic classifier.
import {eyePose,sceneGeometry,segmentBox} from './body-geometry.mjs';

export const HEARING_RATE=24_000, HEARING_DURATION_MS=320;
const SPEED=343, EAR_SPAN=.176, MAX_SOURCES=12;
const roomBounds=Object.freeze({x:4.12,z:3.13,h:2.75});
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const finite=(p)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z);
const delta=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const norm=p=>Math.hypot(p.x,p.y,p.z);
const distance=(a,b)=>norm(delta(a,b));
const value=(n,d)=>Number.isFinite(n)?n:d;
const round=(v,p=3)=>Number(v.toFixed(p));
const D=Object.freeze({
 tap:Object.freeze([.087,710,1580,.24,21]),
 knock:Object.freeze([.155,132,385,.17,22]),
 chime:Object.freeze([.205,982,2365,.03,13]),
 rustle:Object.freeze([.144,210,665,.76,19]),
});
export function generateTransient(kind='tap',seed=1){
 const [seconds,low,high,noise,damping]=Object.hasOwn(D,kind)?D[kind]:D.tap;
 const samples=new Float32Array(Math.round(seconds*HEARING_RATE));
 let prng=Number.isFinite(seed)?seed>>>0:1,last=0;
 for(let i=0;i<samples.length;i++){
  const t=i/HEARING_RATE;
  prng=(Math.imul(prng,1664525)+1013904223)>>>0;
  const white=prng/2147483648-1,air=white-last*.45;
  last=white;
  const amp=Math.min(t*3200,1)*Math.exp(-damping*t);
  const hiss=kind==='rustle'?.48+.52*Math.sin(t*87)**2:1;
  samples[i]=amp*(.47*Math.sin(t*2*Math.PI*low)+.22*Math.sin(t*2*Math.PI*high)*Math.exp(-11*t)+noise*air*hiss);
 }
 return samples;
}

function ears(body){
 const {center,yaw}=eyePose(body),c=Math.cos(yaw),s=Math.sin(yaw);
 const origin={x:center.x-.073*c,y:center.y-.042,z:center.z-.073*s};
 const half=EAR_SPAN*.5;
 return {origin,rightVector:{x:-s,z:c},
  left:{x:origin.x+s*half,y:origin.y,z:origin.z-c*half},
  right:{x:origin.x-s*half,y:origin.y,z:origin.z+c*half}};
}
function acoustics(world){
 // Not the optical visible flag: a hidden solid can still muffle sound.
 const objects=Array.isArray(world.objects)?world.objects:[];
 return sceneGeometry(objects.filter(o=>o&&o.solid!==false&&!o.held&&o.available!==false)
  .map(o=>({...o,visible:true})));
}
function blockers(a,b,geometry,ignore){
 const found=new Set();
 for(const o of geometry){
  if(o.id===ignore||found.has(o.id)||segmentBox(a,b,o)===null)continue;
  found.add(o.id);
  if(found.size===3)break;
 }
 return found;
}
const planes=[
 ['x',-roomBounds.x,.19],['x',roomBounds.x,.19],['z',-roomBounds.z,.19],
 ['z',roomBounds.z,.19],['y',0,.20],['y',roomBounds.h,.15],
];
function reflectionPaths(src,ear,geometry,ignore){
 const paths=[];
 for(const [axis,plane,reflection] of planes){
  const im={...src,[axis]:2*plane-src[axis]},dist=distance(ear,im),run=im[axis]-ear[axis];
  if(Math.abs(run)<1e-8)continue;
  const t=(plane-ear[axis])/run;
  if(t<1e-6||t>1-1e-6)continue;
  const re={x:ear.x+t*(im.x-ear.x),y:ear.y+t*(im.y-ear.y),z:ear.z+t*(im.z-ear.z)};
  if(Math.abs(re.x)>roomBounds.x+.001||Math.abs(re.z)>roomBounds.z+.001||re.y<-.001||re.y>roomBounds.h+.001)continue;
  const a=blockers(src,re,geometry,ignore),b=blockers(re,ear,geometry,ignore);
  paths.push({dist,occluded:Math.min(3,new Set([...a,...b]).size),reflection});
 }
 return paths.sort((a,b)=>a.dist-b.dist).slice(0,3);
}
function mix(out,src,sourceRate,rate,offset,gain,cutoff){
 const start=Math.max(0,Math.ceil(offset)),end=Math.min(out.length,Math.ceil(offset+src.length*rate/sourceRate));
 if(start>=end||gain<.00001)return;
 const step=sourceRate/rate,follow=1-Math.exp(-2*Math.PI*cutoff/rate);
 let lp=0;
 for(let i=start;i<end;i++){
  const x=(i-offset)*step,j=Math.floor(x),a=src[j]||0,b=src[j+1]||0;
  const v=a+(b-a)*(x-j);
  lp+=(v-lp)*follow;
  out[i]+=gain*lp;
 }
}
function pathMix(out,emitter,path,rate,shadow,startMs,sourceRate){
 const {dist,occluded,reflection}=path;
 const distanceGain=1/(1+dist*.79);
 const gain=emitter.gain*reflection*distanceGain*Math.pow(.38,occluded)*(1-.42*shadow);
 const cutoff=occluded?1000+710/(occluded+.30):10000-7000*shadow;
 mix(out,emitter.samples,sourceRate,rate,(startMs*.001+dist/SPEED)*rate,gain,cutoff);
}

// Trusted transducer receives the simulated emitters and environment. Its
// return value is the equivalent of an ear recording, not a scene listing.
export function captureBinaural(world,sources=[],{sampleRate=HEARING_RATE,durationMs=HEARING_DURATION_MS,reflect=true}={}){
 if(!world?.body||!Array.isArray(sources)||sources.length>MAX_SOURCES||
  !Number.isInteger(sampleRate)||sampleRate<8000||sampleRate>48000||
  !Number.isFinite(durationMs)||durationMs<16||durationMs>1500)throw TypeError('Invalid binaural capture');
 const n=Math.ceil(sampleRate*durationMs/1000),left=new Float32Array(n),right=new Float32Array(n);
 const receiver=ears(world.body),geometry=acoustics(world);
 for(const source of sources){
  const p=source?.position,src=source?.samples,rate=value(source?.sampleRate,HEARING_RATE);
  if(!finite(p)||!(src instanceof Float32Array)||src.length>72_000||!Number.isInteger(rate)||rate<8000||rate>48000)continue;
  const startMs=clamp(value(source.startMs,16),0,durationMs),emitter={samples:src,gain:clamp(value(source.gain,1),0,1)};
  const h=Math.hypot(p.x-receiver.origin.x,p.z-receiver.origin.z);
  const lateral=h>.001?((p.x-receiver.origin.x)*receiver.rightVector.x+(p.z-receiver.origin.z)*receiver.rightVector.z)/h:0;
  for(const [side,out] of [['left',left],['right',right]]){
   const ear=receiver[side],shadow=side==='left'?Math.max(0,lateral):Math.max(0,-lateral);
   const dist=distance(p,ear);
   const occluded=blockers(p,ear,geometry,source.emitterId).size;
   // A blocked direct ray survives in quiet, low-passed form (diffraction proxy).
   pathMix(out,emitter,{dist,occluded,reflection:1},sampleRate,shadow,startMs,rate);
   if(reflect)for(const rx of reflectionPaths(p,ear,geometry,source.emitterId))
    pathMix(out,emitter,rx,sampleRate,.25,startMs,rate);
  }
 }
 let peak=0;
 for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
 if(peak>.98)for(let i=0,k=.98/peak;i<n;i++){left[i]*=k;right[i]*=k;}
 return Object.freeze({tick:Number.isSafeInteger(world.step)?world.step:0,sampleRate,left,right});
}

const quiet=Object.freeze({heard:false,bearing:'unknown',bearingDeg:null,level:0,confidence:0,
 arrivalSkewMs:null,tone:'none',spectrum:Object.freeze([0,0,0])});
function onset(arr,peak){
 const threshold=Math.max(.0008,peak*.12);
 for(let i=1;i<arr.length;i++)if(Math.abs(arr[i])>=threshold&&Math.abs(arr[i-1])>=threshold*.40)return i-1;
 return null;
}
function firstEnergy(arr,from,n){
 let e=0;for(let i=from;i<Math.min(from+n,arr.length);i++)e+=arr[i]*arr[i];
 return e;
}
function narrowLag(l,r,at,rate){
 const radius=Math.ceil(EAR_SPAN/SPEED*rate)+2,win=Math.round(rate*.009);
 let best=-Infinity,lagBest=0;
 for(let lag=-radius;lag<=radius;lag++){
  let lr=0,el=0,er=0;
  for(let i=at;i<Math.min(l.length-radius,at+win);i++){
   let j=i+lag;if(j<0)continue;
   const a=l[i],b=r[j];lr+=a*b;el+=a*a;er+=b*b;
  }
  const score=lr/(Math.sqrt(el*er)||1e-8)-.0006*Math.abs(lag);
  if(score>best){best=score;lagBest=lag;}
 }
 return {lag:lagBest,match:clamp(best,0,1)};
}
function frequencyBands(inputL,inputR,rate,at){
 let slow=0,fast=0,e0=0,e1=0,e2=0;
 const slowA=1-Math.exp(-2*Math.PI*425/rate),fastA=1-Math.exp(-2*Math.PI*1850/rate);
 for(let i=at;i<Math.min(inputL.length,at+rate*.07);i++){
  const v=(inputL[i]+inputR[i])*.5;
  slow+=(v-slow)*slowA;fast+=(v-fast)*fastA;
  e0+=slow*slow;e1+=(fast-slow)**2;e2+=(v-fast)**2;
 }
 const e=e0+e1+e2;
 return e>1e-10?[e0/e,e1/e,e2/e]:[0,0,0];
}

// Resident-side analysis accepts only sample arrays and their cadence.
// Coordinates, emitter kind, geometry and reflections are unavailable here.
export function analyzeBinaural(frame){
 const {sampleRate:rate,left:l,right:r}=frame??{};
 if(!Number.isInteger(rate)||rate<8000||rate>48000||!(l instanceof Float32Array)||!(r instanceof Float32Array)||
  l.length!==r.length||!l.length||l.length>rate*1.5)throw TypeError('Invalid ear recording');
 let pl=0,pr=0;
 for(let i=0;i<l.length;i++){
  pl=Math.max(pl,Math.abs(l[i])||0);pr=Math.max(pr,Math.abs(r[i])||0);
 }
 const ol=onset(l,pl),or=onset(r,pr);
 if(ol===null&&or===null)return quiet;
 const at=Math.min(ol??r.length,or??l.length),win=Math.round(rate*.012);
 const el=firstEnergy(l,at,win),er=firstEnergy(r,at,win);
 const level=clamp(Math.sqrt((el+er)*.5/win)*3.8,0,1);
 const ild=(er-el)/(er+el||1e-12);
 const lag=ol===null||or===null?null:narrowLag(l,r,at,rate);
 const skew=lag?lag.lag/rate*1000:null;
 const trial=lag&&lag.match>.28?clamp(-lag.lag/(EAR_SPAN/SPEED*rate),-1,1):ild;
 const inferred=clamp(trial*.78+ild*.22,-1,1);
 const anyDirection=Math.abs(inferred)>.10;
 const bearing=level<.009?'unknown':anyDirection?(inferred<0?'left':'right'):'near-center';
 const confidence=clamp((.35+(lag?.match??.15)*.43+.12*Math.abs(ild))*Math.min(1,level/.17)*
  (bearing==='near-center'?.8:1),0,.92);
 const bands=frequencyBands(l,r,rate,at),tone=bands[0]>.53?'dull':bands[2]>.42?'bright':'mixed';
 return Object.freeze({heard:true,bearing,bearingDeg:bearing==='unknown'?null:Math.round(Math.asin(inferred)*180/Math.PI/5)*5,
  level:round(level),confidence:round(confidence),arrivalSkewMs:skew===null?null:round(skew),
  tone,spectrum:Object.freeze(bands.map(n=>round(n)))});
}
