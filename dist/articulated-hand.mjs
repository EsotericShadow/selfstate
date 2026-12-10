import {palmPose} from './hand-rig.mjs';
import {residentHandFrames} from './resident-hand-input.mjs';
import {residentVertex} from './world-body.mjs';
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,t)=>a.map(v=>v*t);
const norm=a=>mul(a,1/(Math.hypot(...a)||1));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
const vec=p=>[p.x,p.y,p.z];
export const PALM_KEYS=['index','middle','ring','little','thumb'];
export const restWrist=side=>[side==='left'?-.463:.463,-.028,1.182];
export const restElbow=side=>[side==='left'?-.355:.355,.002,1.414];
export const restShoulder=side=>[side==='left'?-.244:.244,.006,1.549];
export const bakedHandFace=(vertices,face)=>face.slice(0,3).every(i=>Math.abs(vertices[i][0])>.407&&vertices[i][2]<1.177);
export function handTransform(p,frame){
 const [x,y,z]=p,q=clamp(frame.pitch??0,-Math.PI/2,Math.PI/2);
 const f=z*Math.cos(q)-y*Math.sin(q),c=Math.cos(frame.yaw),s=Math.sin(frame.yaw);
 return [frame.wrist.x+f*c-x*s,frame.wrist.y+y*Math.cos(q)+z*Math.sin(q),frame.wrist.z+f*s+x*c];
}
export function handFrame(body,side,stride=0){
 const active=residentHandFrames(body).find(f=>f.side===side);
 if(active)return active;
 const w=residentVertex(restWrist(side),body,stride),e=residentVertex(restElbow(side),body,stride);
 const d=sub(w,e),k=Math.hypot(d[0],d[2]);
 return {side,wrist:{x:w[0],y:w[1],z:w[2]},yaw:k>1e-6?Math.atan2(d[2],d[0]):body.yaw,pitch:Math.atan2(d[1],k)};
}
function finger(points,keys,radii,side,digit,mesh){
 const path=keys.map(k=>vec(points[k])), ring=(center,dir,w,h)=>{
  // Keep the lateral ring axis perpendicular to the moving digit, including splay.
  const depth=norm(dir),normal=norm(cross(depth,[1,0,0])),lateral=norm(cross(normal,depth));
  const first=mesh.vertices.length;
  for(let j=0;j<12;j++){
   const t=j*Math.PI/6;
   mesh.vertices.push(add(center,add(mul(lateral,Math.cos(t)*w),mul(normal,Math.sin(t)*h))));
  }
  return first;
 };
 let last=null;
 const append=(c,d,w,h)=>{
  const here=ring(c,d,w,h);
  if(last!==null)for(let j=0;j<12;j++){const k=(j+1)%12;mesh.triangles.push([last+j,last+k,here+k,0],[last+j,here+k,here+j,0]);}
  last=here;return here;
 };
 path.forEach((p,i)=>{
  const dir=sub(path[Math.min(i+1,3)],path[Math.max(i-1,0)]);
  const w=radii[i],h=w*.76;
  const start=append(p,dir,w,h);
  const joint=keys[i],base=side+'.'+digit+'.';
  if(joint==='pad'){
   const end=mesh.vertices.push([...p])-1;
   for(let j=0;j<12;j++)mesh.triangles.push([start+j,start+(j+1)%12,end,0]);
   mesh.receptors[base+'tip']=end;
   mesh.receptors[base+'tip-left']=start+6;
   mesh.receptors[base+'tip-right']=start;
  }else{
   mesh.receptors[base+joint+'-left']=start+6;
   mesh.receptors[base+joint+'-right']=start;
   const next=path[i+1],r=(w+radii[i+1])*.51;
   append(mix(p,next,.51),sub(next,p),r,r*.76);
   if(i===2)append(mix(p,next,.83),sub(next,p),w*.74,w*.56);
  }
 });
}
export function handMesh(frame){
 const {side,joints}=frame,s=side==='left'?-1:1;
 const mesh={vertices:[],triangles:[],receptors:{}};
 const shapes=[[-.024,.024,-.039,.017],[-.043,.040,-.014,.020],[-.042,.041,.012,.017],[-.040,.038,.020,.012]];
 for(const [a,b,z,height] of shapes)for(let j=0;j<12;j++){
  const rad=j*Math.PI/6,rx=(b-a)*.5;
  mesh.vertices.push([(a+rx+rx*Math.cos(rad))*s,.002+height*Math.sin(rad),z]);
 }
 for(let r=0;r<3;r++)for(let j=0;j<12;j++){
  const k=(j+1)%12,a=r*12,b=(r+1)*12;
  mesh.triangles.push([a+j,a+k,b+k,0],[a+j,b+k,b+j,0]);
 }
 for(let j=1;j<11;j++)mesh.triangles.push([0,j+1,j,0],[36,36+j,37+j,0]);
 const p=palmPose(joints,side);
 for(const [i,d] of PALM_KEYS.entries()){
  const w=[.0088,.0094,.0087,.0075,.0104][i];
  finger(p[d],d==='thumb'?['cmc','mcp','ip','pad']:['mcp','pip','dip','pad'],[w,w*.95,w*.79,w*.41],side,d,mesh);
 }
 mesh.vertices=mesh.vertices.map(p=>handTransform(p,frame));
 return mesh;
}
const bell=(v,c,w)=>Math.exp(-(((v-c)/w)**2));
export function remodelVertex([x,d,h]){
 const a=Math.abs(x);
 // Subtle contour changes only. Keep the original head, clothing and silhouette scale.
 const arm=a>.203+Math.max(0,1.53-h)*.46&&h>.99&&h<1.61;
 if(arm){
  const b=bell(h,1.43,.105),e=bell(h,1.38,.046),f=bell(h,1.28,.075);
  d=d*(1+.13*b-.06*e+.11*f);
 }else if(h>.17&&h<.98){
  const quad=bell(h,.81,.13),k=bell(h,.56,.050),ca=bell(h,.44,.118),shin=bell(h,.34,.105);
  d-= (d<-.035?.015*quad+.012*k+.006*shin:0);
  d+= (d>.015?.013*ca:0);
 }
 return [x,d,h];
}
function projectLine(p,a,b){
 const axis=sub(b,a),q=sub(p,a);
 const t=clamp(q.reduce((s,n,i)=>s+n*axis[i],0)/(Math.hypot(...axis)**2),0,1);
 const at=add(a,mul(axis,t));return {t,at,d:Math.hypot(...sub(p,at))};
}
export function modelVertex(vertex,body,stride=0){
 const rem=remodelVertex(vertex),base=residentVertex(rem,body,stride),hand=body.handPose;
 if(!hand?.wrist||!hand.elbow||!hand.shoulder||Math.abs(vertex[0])<.23||vertex[2]<1.12||vertex[2]>1.62)return base;
 const side=vertex[0]<0?'left':'right';if(side!==hand.side)return base;
 const [s,e,w]=[restShoulder(side),restElbow(side),restWrist(side)].map(v=>residentVertex(v,body,stride));
 const a=projectLine(base,s,e),b=projectLine(base,e,w),upper=a.d<b.d,o=upper?a:b;
 if(o.d>.115)return base;
 const u=upper?vec(hand.shoulder):vec(hand.elbow),v=upper?vec(hand.elbow):vec(hand.wrist);
 const center=mix(u,v,o.t),a0=norm(sub(upper?e:w,upper?s:e)),a1=norm(sub(v,u));
 const n0=norm(cross(a0,[Math.cos(body.yaw),0,Math.sin(body.yaw)])),b0=cross(a0,n0);
 const n1=norm(cross(a1,[Math.cos(body.yaw),0,Math.sin(body.yaw)])),b1=cross(a1,n1);
 const off=sub(base,o.at),dot=(x,y)=>x.reduce((sum,k,i)=>sum+k*y[i],0);
 return add(center,add(mul(n1,dot(off,n0)),mul(b1,dot(off,b0))));
}
