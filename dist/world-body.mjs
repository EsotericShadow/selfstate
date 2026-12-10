// Blender forward (-Y) is mapped to the resident's authoritative world yaw.
// The world-space vertex has no spectator/camera inputs.
export function residentVertex(vertex,body,stride=0){
 let [x,y,z]=vertex;
 const yaw=Number.isFinite(body.yaw)?body.yaw:0, pose=body.pose??'idle';
 if(z<.99)y+=Math.sign(x)*stride*(1-z/.99)*.62;
 else if(Math.abs(x)>.24&&z>1.01&&z<1.57)y-=Math.sign(x)*stride*Math.min(1,(Math.abs(x)-.23)*3)*.55;
 // Head turns about the base of the skull, not the hips or the camera.
 if(z>1.62){
  const weight=Math.min(1,(z-1.62)/.10);
  const a=(body.headYaw||0)*weight, b=(body.headPitch||0)*weight;
  const fy=-y*Math.cos(b)-(z-1.69)*Math.sin(b);
  z=1.69-y*Math.sin(b)+(z-1.69)*Math.cos(b);
  [x,y]=[x*Math.cos(a)+fy*Math.sin(a),-fy*Math.cos(a)+x*Math.sin(a)];
 }
 if(/sit|rest|sleep/.test(pose)){if(z<1.02){y-=Math.sin(z/1.02*Math.PI)*.33;z*=.66;}else z-=.32;}
 const c=Math.cos(yaw),s=Math.sin(yaw);
 return [body.x-y*c-x*s,(body.y??0)+z,body.z-y*s+x*c];
}
