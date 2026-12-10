const MAX_RETINA=64;
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const point=(range,az,el)=>[range*Math.sin(az)*Math.cos(el),range*Math.sin(el),range*Math.cos(az)*Math.cos(el)];
const within=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
// Front end consumes sensor returns, not the world object graph. A production
// emitter must generate these from depth/occlusion and lighting, not world IDs.
export function decodeRetina(rays){
 if(!Array.isArray(rays)||rays.length>MAX_RETINA)throw RangeError('Expected a frame of up to 64 retinal samples');
 return Object.freeze(rays.flatMap((r,channel)=>{
  if(!r||r.visible!==true||!within(r.bearing,-Math.PI,Math.PI)||!within(r.elevation,-Math.PI/2,Math.PI/2)||
     !within(r.light,0,1)||r.light<.12)return [];
  const hasDepth=within(r.depth,.05,20),rgba=Array.isArray(r.rgba)&&r.rgba.length===4&&r.rgba.every(v=>Number.isInteger(v)&&v>=0&&v<=255)?Object.freeze([...r.rgba]):null;
  if(!hasDepth&&!rgba)return [];
  const snap=(n,d)=>Math.round(n/d)*d;
  const resolution=r.light<.45?.25:.10;
  const angle=r.light<.45?.10:.035;
  const depth=clamp(snap(r.depth,resolution),.05,20);
  const bearing=snap(r.bearing,angle),elevation=snap(r.elevation,angle);
  const phase=r.phase&&['unknown','air-like','liquid-like','solid-like','gel-like'].includes(r.phase.label)&&within(r.phase.confidence,0,1)?
   Object.freeze({label:r.phase.label,confidence:r.phase.confidence}):null;
  return [Object.freeze({channel,xyz:hasDepth?Object.freeze(point(depth,bearing,elevation)):null,
   confidence:snap(r.light,.05),precision:hasDepth?resolution:null,rgba,bearing,elevation,phase})];
 }));
}

// Only this boundary mints accepted estimation records. Everything else
// (including debug payloads) stays on the simulator side of the interface.
const estimates=new WeakSet();
const seal=output=>{Object.freeze(output);estimates.add(output);return output;};
export const isSensoryEstimate=x=>!!x&&estimates.has(x);
const tickOK=t=>Number.isSafeInteger(t)&&t>=0;
const Q=(value,step)=>Number((Math.round(value/step)*step).toFixed(6));
const safe=(value,low=0,high=1)=>Number.isFinite(value)?clamp(value,low,high):0;
const sides=new Set(['left','right']);
const phases=new Set(['approach','grasp','carry','lift','withdraw','settle']);
export function estimateTouch(input){
 const {tick,receptor,source='body-sensor'}=input??{};
 if(!tickOK(tick)||typeof receptor!=='string'||!/^[-a-zA-Z0-9:.]{1,120}$/.test(receptor)||
    !['body-sensor','solver','fixture'].includes(source))throw TypeError('Unrecognized touch channel');
 const pressure=Q(safe(input.pressure),.02),slip=Q(safe(input.slip),.05);
 const thermal=Q(safe(input.thermal,-1,1),.05),comfort=Q(safe(input.comfort),.05);
 return seal({kind:'touch',tick,receptor,pressure,slip,thermal,comfort,source,
  confidence:pressure<.10?.48:pressure<.35?.72:.91,
  precision:Object.freeze({pressure:.02,slip:.05,thermal:.05})});
}
export function readMotorIntent(command){
 // Efference copy: intended movement, not proof that movement occurred.
 const phase=phases.has(command?.phase)?command.phase:null,side=sides.has(command?.side)?command.side:null;
 if(!side||!phase)return null;
 return Object.freeze({kind:phase,side});
}
export function estimateBody(input,intent,tick){
 if(!tickOK(tick)||!input)throw TypeError('Expected a body sensor sample');
 const self=Object.freeze(Object.fromEntries(['breath','fatigue','thirst','hunger'].map(channel=>[
  channel,Number.isFinite(input[channel])?Q(safe(input[channel]),.05):null])));
 const raw=input.limb;
 const sameSide=sides.has(raw?.side);
 const limb=sameSide&&Number.isFinite(raw.extension)&&Number.isFinite(raw.flexion)?Object.freeze({
  side:raw.side,extension:Q(safe(raw.extension),.05),flexion:Q(safe(raw.flexion),.05),confidence:.82
 }):null;
 const efference=intent&&sides.has(intent.side)&&phases.has(intent.kind)?
  Object.freeze({kind:intent.kind,side:intent.side}):null;
 const agreement=limb&&efference?(limb.side===efference.side?'same-side':'different-side'):'unconfirmed';
 const neck=input.neck&&Number.isFinite(input.neck.turn)&&Number.isFinite(input.neck.tilt)?Object.freeze({
  turn:Q(safe(input.neck.turn,-1,1),.05),tilt:Q(safe(input.neck.tilt,-1,1),.05),confidence:.85}):null;
 return seal({kind:'body',tick,self,limb,neck,efference,agreement});
}

export function estimateHearing(input,tick){
 if(!tickOK(tick)||input?.heard!==true||!Number.isFinite(input.level)||!Number.isFinite(input.confidence))return null;
 const bearing=['left','right','near-center','unknown'].includes(input.bearing)?input.bearing:'unknown';
 const tone=['dull','bright','mixed','none'].includes(input.tone)?input.tone:'mixed';
 return seal({kind:'hearing',tick,bearing,level:Q(safe(input.level),.025),
  confidence:Q(safe(input.confidence),.05),tone});
}
