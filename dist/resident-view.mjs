// The spectator view and simulated eyes never write to one another.
export function residentCamera(eyes,width,height,near=.09){
 const {center,yaw,pitch}=eyes;
 const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
 const focal=Math.max(width/(2*Math.tan(.99)),height/(2*Math.tan(.76)));
 const toEye=([x,y,z])=>{
  x-=center.x;y-=center.y;z-=center.z;
  const ahead=x*c+z*s;
  return [-x*s+z*c,y*cp-ahead*sp,ahead*cp+y*sp];
 };
 const pixel=([x,y,z])=>[width/2+focal*x/z,height/2-focal*y/z,-z];
 const cross=(a,b)=>{
  const t=(near-a[2])/(b[2]-a[2]);
  return [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),near];
 };
 return {
  focal,
  point(v){const p=toEye(v);return p[2]>=near?pixel(p):null;},
  polygon(v){
   const q=v.map(toEye),out=[];
   for(let i=0;i<q.length;i++){
    const a=q[(i+q.length-1)%q.length],b=q[i],ai=a[2]>=near,bi=b[2]>=near;
    if(ai!==bi)out.push(cross(a,b));
    if(bi)out.push(b);
   }
   return out.length>=3?out.map(pixel):[];
  },
  line(a,b){
   a=toEye(a);b=toEye(b);
   if(a[2]<near&&b[2]<near)return null;
   if(a[2]<near)a=cross(a,b);
   if(b[2]<near)b=cross(b,a);
   return [pixel(a),pixel(b)];
  }
 };
}
