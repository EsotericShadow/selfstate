// The source mesh is x=left/right, y=depth (negative is forward),
// z=height. Normalize it to the resident's 1.82 m standing rig.
import {siteXYZ,anatomy} from './body-map.mjs';
const f=Object.freeze;
export const RIG_HEIGHT=1.82;
const u=x=>Number.isFinite(x)&&x>=0&&x<=1;

// Rest-pose region labels are separate from 1 mm receptor addresses.
export function regionAt([x,d,h]){
 const a=Math.abs(x),side=x<0?'left':'right',half=(name)=>side+'.'+name;
 const front=d<-.045, back=d>.045;
 if(h>1.735){
  if(h>1.925)return 'head.scalp';
  if(a>.087)return half('ear');
  if(!front)return back?'head.back':'head.temple';
  if(h>1.865)return 'face.forehead';
  if(h>1.817 && a>.016)return half('eye-area');
  if(h>1.797&&a<.030)return 'face.nose';
  if(h>1.75&&a<.035)return 'face.mouth-chin';
  return half('cheek-jaw');
 }
 if(h>1.565&&a<.105)return front?'neck.front':'neck.back';
 if(a>.202+Math.max(0,1.53-h)*.46&&h>.88){
  if(a>.491)return half(front?'hand.palm':'hand.back');
  if(a>.447)return half('wrist');
  if(a>.341)return half('forearm');
  if(a>.292)return half('elbow');
  if(a>.231)return half('upper-arm');
  return half('shoulder');
 }
 if(h>1.36)return half(front?'chest':back?'upper-back':'ribs');
 if(h>1.12)return half(front?'abdomen':back?'lower-back':'flank');
 if(h>.964)return half(front?'pelvis':'hips-glutes');
 if(h>.638)return half(front?'thigh.front':'thigh.back');
 if(h>.52)return half(front?'knee.front':'knee.back');
 if(h>.186)return half(front?'shin':'calf');
 if(h>.105)return half('ankle');
 if(d<-.087)return half('toes');
 if(d>.034)return half('heel');
 return half(h<.035?'sole':'foot.top');
}
export class SurfaceAtlas {
 #v;#t;#regions;#scale;#floor;#coverage;
 #digit=new Map(anatomy().map(a=>[a.id,f({...a,region:a.hand+'.'+a.digit+'.'+a.part.replace(/-(left|right)$/,'')})]));
 constructor(mesh){
  if(!Array.isArray(mesh?.vertices)||!Array.isArray(mesh?.triangles)||!mesh.vertices.length||!mesh.triangles.length||
     !mesh.vertices.every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite))||
     !mesh.triangles.every(t=>Array.isArray(t)&&t.slice(0,3).length===3&&t.slice(0,3).every(i=>Number.isInteger(i)&&i>=0&&i<mesh.vertices.length)))throw TypeError('Invalid body mesh');
  this.#v=mesh.vertices.map(v=>f([...v]));
  this.#t=mesh.triangles.map(t=>f(t.slice(0,3)));
  const extent=this.#v.reduce(([a,b],[,,h])=>[Math.min(a,h),Math.max(b,h)],[Infinity,-Infinity]);
  if(extent[1]<=extent[0])throw TypeError('Invalid body height');
  this.#floor=extent[0];this.#scale=RIG_HEIGHT/(extent[1]-extent[0]);
  this.#regions=this.#t.map((_,i)=>regionAt(this.#blend(i,1/3,1/3)));
  const counts={};for(const r of this.#regions)counts[r]=(counts[r]??0)+1;
  this.#coverage=f({faces:this.#t.length,digitReceptors:this.#digit.size,regions:f(counts)});
 }
 #blend(face,b,c){
  const [a0,b0,c0]=this.#t[face],a=1-b-c;
  return this.#v[a0].map((n,i)=>a*n+b*this.#v[b0][i]+c*this.#v[c0][i]);
 }
 locate(face,b,c){
  if(!Number.isInteger(face)||face<0||face>=this.#t.length||!u(b)||!u(c)||b+c>1)throw RangeError('Invalid surface contact coordinates');
  const [x,d,h]=this.#blend(face,b,c);
  const XYZ=siteXYZ({x:x*this.#scale,y:(h-this.#floor)*this.#scale-RIG_HEIGHT/2,z:-d*this.#scale});
  const region=this.#regions[face]; // stable across a single surface triangle
  return f({XYZ,region,id:region+':'+XYZ.join(':')});
 }
 digit(id){return this.#digit.get(id)??null;}
 get coverage(){return this.#coverage;}
}
