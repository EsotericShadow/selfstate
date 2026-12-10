import {pixelAngle,retinalAddress,OVERVIEW_WIDTH as W,OVERVIEW_HEIGHT as H,RETINA_WIDTH as N,RETINA_HEIGHT as M} from './binocular-retina.mjs';
const f=Object.freeze;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const validUnit=x=>Number.isFinite(x)&&x>=0&&x<=1;
function read(eye,i){
 const a=eye.rgba[i*4+3];
 if(!a)return null;
 return {rgba:[eye.rgba[i*4],eye.rgba[i*4+1],eye.rgba[i*4+2],a],cm:eye.depthCm?.[i]||null};
}
// Phase is explicitly a hypothesis. Light transmission alone cannot
// discriminate a liquid, gel or transparent solid. Unobserved is not air.
export function inferPhase({visible,surfaceConsistency=0,mechanics=null}={}){
 if(typeof visible!=='boolean'||!validUnit(surfaceConsistency))return f({label:'unknown',confidence:0,why:'insufficient evidence'});
 if(!visible)return f({label:'unknown',confidence:0,why:'no optical return'});
 const m=mechanics;
 if(m&&[m.flow,m.recovery,m.rigidity,m.gasResponse].every(validUnit)){
  if(m.gasResponse>.78&&m.flow>.7&&m.rigidity<.12)return f({label:'air-like',confidence:.62,why:'gas-like motion and force response'});
  if(m.flow>.65&&m.recovery<.26&&m.rigidity<.24)return f({label:'liquid-like',confidence:.64,why:'flow without elastic recovery'});
  if(m.recovery>.65&&m.flow<.45&&m.rigidity<.52)return f({label:'gel-like',confidence:.59,why:'deformation with recovery'});
  if(m.rigidity>.74&&m.flow<.14)return f({label:'solid-like',confidence:.72,why:'stable surface resists deformation'});
 }
 return f({label:'unknown',confidence:surfaceConsistency>=.8?.28:.12,why:'surface is not evidence of material phase'});
}
export function decodeBinocular(image,{maxSamples=49}={}){
 const base=image?.overview,fovea=image?.fovea;
 if(!image||image.width!==N||image.height!==M||base?.width!==W||base?.height!==H||
    !base.left?.rgba||!base.right?.rgba||!fovea?.left?.rgba||!fovea?.right?.rgba||
    !Number.isInteger(maxSamples)||maxSamples<1||maxSamples>49)throw TypeError('Invalid binocular frame');
 const out=[];
 for(const y of [4,9,14,19,24,29,34])for(const x of [8,21,34,47,60,73,86]){
  const channel=out.length;
  const focused=y===19&&x===47;
  const fy=Math.floor(fovea.height/2),fx=Math.floor(fovea.width/2);
  const tileIndex=fy*fovea.width+fx;
  const l=focused?read(fovea.left,tileIndex):read(base.left,y*W+x);
  const r=focused?read(fovea.right,tileIndex):read(base.right,y*W+x),a=l??r;
  const angles=focused?retinalAddress(fovea.x+fx,fovea.y+fy):pixelAngle(x,y);
  if(!a){out.push(f({visible:false,...angles,depth:0,light:0,phase:inferPhase({visible:false})}));continue;}
  let other=null,best=Infinity;
  if(focused&&l?.cm!=null&&r?.cm!=null&&Math.abs(l.cm-r.cm)<=15)other=r;
  if(!focused&&l?.cm!=null)for(let q=Math.max(0,x-5);q<=Math.min(W-1,x+5);q++){
   const c=read(base.right,y*W+q);
   if(c?.cm==null||Math.abs(l.cm-c.cm)>15)continue;
   const delta=l.rgba.reduce((s,n,k)=>s+Math.abs(n-c.rgba[k]),0);
   if(delta>27)continue;
   const cost=delta+Math.abs(l.cm-c.cm)*.6+Math.abs(q-x)*.5;
   if(cost<best){best=cost;other=c;}
  }
  const matched=other!==null;
  const depth=matched?(l.cm+other.cm)/200:(a.cm??0)/100;
  const light=clamp(Math.max(...a.rgba.slice(0,3))/230,0,1);
  const see={visible:true,...angles,depth,light,rgba:f(a.rgba),source:matched?'binocular-range':depth?'one-eye-range':'color-only',
   phase:inferPhase({visible:true,surfaceConsistency:matched?1:0})};
  out.push(f(see));if(channel+1===maxSamples)return f(out);
 }
 return f(out.slice(0,maxSamples));
}
