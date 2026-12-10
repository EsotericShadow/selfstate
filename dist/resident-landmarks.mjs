import {siteXYZ} from './body-map.mjs';
import {SurfaceAtlas} from './surface-atlas.mjs';
import {bakedHandFace,handFrame,handMesh,modelVertex,remodelVertex} from './articulated-hand.mjs';
const f=Object.freeze;
const neutral=f({x:0,y:0,z:0,yaw:-Math.PI/2,pose:'idle'});
export const bodyFrame=p=>siteXYZ({x:p[0],y:p[1]-.91,z:-p[2]});
export function detailedMesh(raw){
 const clone={...raw,vertices:raw.vertices.map(remodelVertex),triangles:raw.triangles.filter(t=>!bakedHandFace(raw.vertices,t))};
 return clone;
}
const spread=(a,b)=>a.reduce((s,x,i)=>s+(x-b[i])**2,0);
export function bindLandmarks(raw,perRegion=9){
 const mesh=detailedMesh(raw),atlas=new SurfaceAtlas(mesh),groups=new Map();
 for(let i=0;i<mesh.triangles.length;i++){
  const l=atlas.locate(i,1/3,1/3),rows=groups.get(l.region)??[];
  rows.push({face:i,region:l.region,XYZ:l.XYZ});groups.set(l.region,rows);
 }
 const body=[];
 for(const [region,list] of groups){
  const best=[list.shift()];
  while(best.length<perRegion&&list.length){
   let idx=0,score=-1;
   list.forEach((p,i)=>{const min=Math.min(...best.map(b=>spread(b.XYZ,p.XYZ)));if(min>score){score=min;idx=i;}});
   if(score<=0)break;
   best.push(list.splice(idx,1)[0]);
  }
  best.forEach((l,i)=>body.push(f({...l,id:region+'.surface-'+(i+1),faceVertices:f(mesh.triangles[l.face].slice(0,3))})));
 }
 return f({body:f(body),fingers:fingerLandmarks()});
}
// Fingertip receptors of the hand contact solver (table physics), independent of any body mesh.
export function fingerLandmarks(){
 const fingers=[];
 for(const side of ['left','right']){
  const h=handMesh(handFrame(neutral,side));
  for(const [id,vertex] of Object.entries(h.receptors))fingers.push(f({id,region:id.replace(/-(left|right)$/,''),side,vertex,XYZ:bodyFrame(h.vertices[vertex])}));
 }
 return f(fingers);
}
export function posedLandmark(l,mesh,body,stride=0,hand=null){
 if(l.side)return (hand??handMesh(handFrame(body,l.side,stride))).vertices[l.vertex];
 const vv=l.faceVertices.map(i=>modelVertex(mesh.vertices[i],body,stride));
 return vv[0].map((_,i)=>(vv[0][i]+vv[1][i]+vv[2][i])/3);
}
