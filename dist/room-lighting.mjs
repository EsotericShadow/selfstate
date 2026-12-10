const windowLight={x:-1.48,y:1.95,z:-3.075,spread:.57,power:1.12,rgb:[.82,.95,1.12]};
const lampLight={x:2.97,y:1.63,z:1.42,spread:.25,power:1.72,rgb:[1.25,1,.73]};
export function faceNormal(o,x,y,z){
 if(o.shape==='sphere'){
  const xx=x-o.cx,yy=y-o.cy,zz=z-o.cz,n=Math.hypot(xx,yy,zz)||1;
  return [xx/n,yy/n,zz/n];
 }
 if(o.shape==='cylinder'){
  if(Math.abs(y-o.min.y)<.002)return [0,-1,0];
  if(Math.abs(y-o.max.y)<.002)return [0,1,0];
  const xx=x-o.cx,zz=z-o.cz,n=Math.hypot(xx,zz)||1;
  return [xx/n,0,zz/n];
 }
 let xx=x,zz=z;
 if(o.yaw){const rx=x-o.cx,rz=z-o.cz;xx=o.cx+rx*o.c+rz*o.s;zz=o.cz-rx*o.s+rz*o.c;}
 const values=[Math.abs(xx-o.min.x),Math.abs(xx-o.max.x),Math.abs(y-o.min.y),Math.abs(y-o.max.y),Math.abs(zz-o.min.z),Math.abs(zz-o.max.z)];
 let q=0;for(let j=1;j<6;j++)if(values[j]<values[q])q=j;
 const nx=q===0?-1:q===1?1:0,ny=q===2?-1:q===3?1:0,nz=q===4?-1:q===5?1:0;
 return [nx*o.c-nz*o.s,ny,nx*o.s+nz*o.c];
}
// Shadow visibility is measured from the receiver to physical light sources.
export function lightField(boxes,lamp,display,intersect){
 const lights=lamp?[windowLight,lampLight]:[windowLight];
 const cache=new Map(),g=display?22:7,taps=display?[-.7,0,.7]:[0];
 return (x,y,z,n,receiver)=>{
  const ix=Math.round(x*g)+128,iy=Math.round(y*g)+16,iz=Math.round(z*g)+128;
  const sn=(Math.round(n[0]*4)+4)*81+(Math.round(n[1]*4)+4)*9+Math.round(n[2]*4)+4;
  const key=((ix+256*(iz+256*iy))*729+sn)*128+receiver+1;
  const old=cache.get(key);if(old)return old;
  const rgb=lamp?[.33,.30,.25]:[.23,.25,.30];
  for(const l of lights){
   let energy=0;
   for(const t of taps){
    const dx=l.x+t*l.spread-x,dy=l.y+(l===windowLight?t*.23:0)-y,dz=l.z-z;
    const d=Math.hypot(dx,dy,dz)||1,ux=dx/d,uy=dy/d,uz=dz/d;
    const diffuse=Math.max(0,ux*n[0]+uy*n[1]+uz*n[2]);
    if(diffuse<.015)continue;
    let trans=1;
    for(let i=0;i<boxes.length;i++){
     const o=boxes[i];
     if(i===receiver||l===lampLight&&o.emitter)continue;
     if(intersect(o,x+.015*n[0],y+.015*n[1],z+.015*n[2],ux,uy,uz,d-.05)<d-.05){
      trans*=1-o.rgba[3]/255;if(trans<.02)break;
     }
    }
    energy+=l.power*diffuse*trans/(.72+.19*d*d);
   }
   for(let k=0;k<3;k++)rgb[k]+=energy/taps.length*l.rgb[k];
  }
  if(cache.size<18000)cache.set(key,rgb);
  return rgb;
 };
}
