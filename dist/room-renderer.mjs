// Depth-buffered spectator renderer for Room 01.
// The scene is still described by embodied.mjs every frame (same shapes, same colours);
// this module only rasterises it with WebGL so surfaces hide each other by real depth,
// instead of being painted back to front.
import * as THREE from './vendor/three/three.module.js';

const colorCache=new Map();
export function parseColor(str){
 let c=colorCache.get(str);if(c)return c;
 if(str.startsWith('rgb')){const n=str.match(/[\d.]+/g).map(Number);c=[n[0]/255,n[1]/255,n[2]/255,n.length>3?n[3]:1];}
 else{const h=str.slice(1);c=[parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255,h.length>=8?parseInt(h.slice(6,8),16)/255:1];}
 c=c.map(v=>Number.isFinite(v)?v:0);
 if(colorCache.size>4000)colorCache.clear();
 colorCache.set(str,c);return c;
}
// Colours in the scene description are sRGB, as they were for the 2D canvas.
const lin=v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4);

class Batch{
 constructor(alpha){
  this.alpha=alpha;this.stride=alpha?4:3;this.cap=0;this.n=0;
  this.geometry=new THREE.BufferGeometry();
  this.geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1e4);
  this.grow(1<<15);
 }
 grow(cap){
  const p=new Float32Array(cap*3),c=new Float32Array(cap*this.stride);
  if(this.pos){p.set(this.pos.subarray(0,this.n*3));c.set(this.col.subarray(0,this.n*this.stride));}
  this.pos=p;this.col=c;this.cap=cap;
  this.pa=new THREE.BufferAttribute(p,3).setUsage(THREE.DynamicDrawUsage);
  this.ca=new THREE.BufferAttribute(c,this.stride).setUsage(THREE.DynamicDrawUsage);
  this.geometry.setAttribute('position',this.pa);this.geometry.setAttribute('color',this.ca);
 }
 vertex(x,y,z,rgba){
  if(this.n>=this.cap)this.grow(this.cap*2);
  const i=this.n++,s=this.stride;
  this.pos[i*3]=x;this.pos[i*3+1]=y;this.pos[i*3+2]=z;
  this.col[i*s]=lin(rgba[0]);this.col[i*s+1]=lin(rgba[1]);this.col[i*s+2]=lin(rgba[2]);if(s===4)this.col[i*s+3]=rgba[3];
 }
 finish(){
  this.geometry.setDrawRange(0,this.n);
  this.pa.needsUpdate=true;this.ca.needsUpdate=true;
  this.pa.clearUpdateRanges();this.ca.clearUpdateRanges();
  this.pa.addUpdateRange(0,this.n*3);this.ca.addUpdateRange(0,this.n*this.stride);
 }
}

export function createRoomRenderer(canvas){
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:false});
 renderer.setClearColor(0x000000,0);
 renderer.outputColorSpace=THREE.SRGBColorSpace;
 const scene=new THREE.Scene();
 const solid=new Batch(false), clear=new Batch(true);
 const solidMesh=new THREE.Mesh(solid.geometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
 const clearMesh=new THREE.Mesh(clear.geometry,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,transparent:true,depthWrite:false}));
 solidMesh.frustumCulled=clearMesh.frustumCulled=false;clearMesh.renderOrder=2;
 scene.add(solidMesh,clearMesh);
 // Lights only affect lit materials (his body); the room's colours are still baked per face.
 const hemi=new THREE.HemisphereLight(0xfff2e0,0x6b5a45,1.5),sun=new THREE.DirectionalLight(0xfff0dc,1.2),lampLight=new THREE.PointLight(0xffd29a,0,6,1.6);
 sun.position.set(-2.4,4.2,-3.6);scene.add(hemi,sun,sun.target,lampLight);
 function setLighting({lit=1,day=.7,lamp=null}={}){
  hemi.intensity=1.15*lit+.35;sun.intensity=.25+1.15*day;
  if(lamp){lampLight.position.set(lamp.x,1.25,lamp.z);lampLight.intensity=lamp.on?3.2:0;}
 }
 // Lamp glow: a soft additive light sprite, as the 2D radial gradient was.
 const glowCanvas=document.createElement('canvas');glowCanvas.width=glowCanvas.height=128;
 {const g=glowCanvas.getContext('2d'),r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,255,255,1)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,128,128);}
 const glowTex=new THREE.CanvasTexture(glowCanvas);glowTex.colorSpace=THREE.SRGBColorSpace;
 const glows=[];
 function glowSprite(i){
  if(!glows[i]){const m=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));m.renderOrder=3;scene.add(m);glows[i]=m;}
  return glows[i];
 }
 // Inspector marks: small solid dots drawn over everything (no depth test), e.g. where he feels contact.
 const markCanvas=document.createElement('canvas');markCanvas.width=markCanvas.height=64;
 {const g=markCanvas.getContext('2d');g.beginPath();g.arc(32,32,26,0,Math.PI*2);g.fillStyle='#fff';g.fill();g.lineWidth=7;g.strokeStyle='rgba(20,16,12,.85)';g.stroke();}
 const markTex=new THREE.CanvasTexture(markCanvas);markTex.colorSpace=THREE.SRGBColorSpace;
 const marks=[];let markCount=0;
 function mark(x,y,z,px,col){
  if(!marks[markCount]){const m=new THREE.Sprite(new THREE.SpriteMaterial({map:markTex,transparent:true,depthTest:false,depthWrite:false}));m.renderOrder=6;scene.add(m);marks[markCount]=m;}
  const s=marks[markCount++],c=parseColor(col);
  s.visible=true;s.position.set(x,y,z);s.scale.set(px/scale,px/scale,1);
  s.material.color.setRGB(c[0],c[1],c[2],THREE.SRGBColorSpace);s.material.opacity=c[3];
 }
 // Caller video on the resident's monitor.
 const videoGeo=new THREE.BufferGeometry();
 videoGeo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(12),3));
 videoGeo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array([0,1, 1,1, 1,0, 0,0]),2));
 videoGeo.setIndex([0,3,1,1,3,2]);
 const videoMat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
 const videoMesh=new THREE.Mesh(videoGeo,videoMat);videoMesh.frustumCulled=false;videoMesh.visible=false;videoMesh.renderOrder=1;scene.add(videoMesh);
 let videoEl=null;

 const ortho=new THREE.OrthographicCamera(-1,1,1,-1,.05,200);
 const persp=new THREE.PerspectiveCamera(60,1,.09,80);
 let camera=ortho, w=1, h=1, scale=100, glowCount=0;
 const view=new THREE.Vector3(), right=new THREE.Vector3(), up=new THREE.Vector3(), tmp=new THREE.Vector3();

 // Room extent used to frame the default view (floor, low walls, window top).
 // Floor slab, standing head height anywhere in the room, and the top of the window.
 const bounds=[];for(const x of [-4.2,4.2])for(const z of [-3.2,3.2])for(const y of [-.15,1.85])bounds.push(new THREE.Vector3(x,y,z));
 bounds.push(new THREE.Vector3(-2.55,2.42,-3.1),new THREE.Vector3(-.4,2.42,-3.1));

 function resize(width,height,pixel){w=width;h=height;renderer.setPixelRatio(pixel);renderer.setSize(width,height,false);}

 // Orbit view. yaw/tilt follow the original projection: screen-right is (cos yaw,0,-sin yaw),
 // the viewer sits along (sin yaw,0,cos yaw) raised by tilt. The room is fitted into the free
 // area between the top and bottom insets so it is never wider than the screen.
 function setOrbit({yaw,tilt,zoom=1,panX=0,panY=0,insetTop=0,insetBottom=0,fitYaw=yaw,fitTilt=tilt,fit='contain'}){
  camera=ortho;
  const fb=basis(fitYaw,fitTilt);
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const b of bounds){const x=b.dot(fb.right),y=b.dot(fb.up);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}
  const availH=Math.max(80,h-insetTop-insetBottom), margin=Math.min(28,w*.04);
  // 'contain' shows the whole room; 'height' fills the free height and lets the sides run off screen (portrait phones).
  const byHeight=(availH-2*margin)/(maxY-minY);
  scale=(fit==='height'?byHeight:Math.min((w-2*margin)/(maxX-minX),byHeight))*zoom;
  const b=basis(yaw,tilt);
  ortho.position.copy(b.back).multiplyScalar(60);
  ortho.up.set(0,1,0);ortho.lookAt(0,0,0);
  // Put the middle of the framed room in the middle of the free area.
  const cx=(minX+maxX)/2, cy=(minY+maxY)/2, screenCx=w/2+panX, screenCy=insetTop+availH/2+panY;
  const left=cx-screenCx/scale, top=cy+screenCy/scale;
  ortho.left=left;ortho.right=left+w/scale;ortho.top=top;ortho.bottom=top-h/scale;
  ortho.updateProjectionMatrix();ortho.updateMatrixWorld();
  view.copy(b.back).negate();right.copy(b.right);up.copy(b.up);
 }
 function basis(yaw,tilt){
  const back=new THREE.Vector3(Math.sin(yaw)*Math.cos(tilt),Math.sin(tilt),Math.cos(yaw)*Math.cos(tilt));
  const r=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
  const u=new THREE.Vector3().crossVectors(back,r).normalize();
  return {back,right:r,up:u};
 }
 // First-person view from the resident's eyes (same pose and focal length as resident-view.mjs).
 function setEye(eyes){
  camera=persp;
  const focal=Math.max(w/(2*Math.tan(.99)),h/(2*Math.tan(.76)));
  persp.fov=2*Math.atan(h/2/focal)*180/Math.PI;persp.aspect=w/h;persp.near=.2;persp.updateProjectionMatrix();
  const {center,yaw,pitch}=eyes,cp=Math.cos(pitch);
  persp.position.set(center.x,center.y,center.z);
  persp.up.set(0,1,0);persp.lookAt(center.x+Math.cos(yaw)*cp,center.y+Math.sin(pitch),center.z+Math.sin(yaw)*cp);
  persp.updateMatrixWorld();
  view.set(Math.cos(yaw)*cp,Math.sin(pitch),Math.sin(yaw)*cp);right.set(-Math.sin(yaw),0,Math.cos(yaw));up.crossVectors(right,view).normalize();
  scale=focal;
 }
 // World point to CSS pixels; null when behind the camera.
 function project([x,y,z]){
  tmp.set(x,y,z).applyMatrix4(camera.matrixWorldInverse);
  if(camera===persp&&tmp.z>-camera.near)return null;
  const d=-tmp.z;tmp.applyMatrix4(camera.projectionMatrix);
  return [(tmp.x+1)/2*w,(1-tmp.y)/2*h,d];
 }
 // Screen box of the framed room for the current camera (CSS pixels).
 function screenBounds(){
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const v of bounds){const p=project([v.x,v.y,v.z]);if(!p)continue;minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);}
  return {minX,maxX,minY,maxY};
 }
 // CSS pixel to the floor plane (y=0).
 const ray=new THREE.Raycaster(), floor=new THREE.Plane(new THREE.Vector3(0,1,0),0), ndc=new THREE.Vector2();
 function groundAt(sx,sy){
  ndc.set(sx/w*2-1,1-sy/h*2);ray.setFromCamera(ndc,camera);
  const p=ray.ray.intersectPlane(floor,new THREE.Vector3());return p?{x:p.x,z:p.z}:null;
 }
 function begin(){solid.n=0;clear.n=0;glowCount=0;markCount=0;videoMesh.visible=false;}
 function tri(a,b,c,rgba){
  const batch=rgba[3]<.999?clear:solid;
  batch.vertex(a[0],a[1],a[2],rgba);batch.vertex(b[0],b[1],b[2],rgba);batch.vertex(c[0],c[1],c[2],rgba);
 }
 function triColors(a,b,c,ca,cb,cc){
  const batch=(ca[3]<.999||cb[3]<.999||cc[3]<.999)?clear:solid;
  batch.vertex(a[0],a[1],a[2],ca);batch.vertex(b[0],b[1],b[2],cb);batch.vertex(c[0],c[1],c[2],cc);
 }
 function poly(points,col){const c=typeof col==='string'?parseColor(col):col;for(let i=1;i+1<points.length;i++)tri(points[0],points[i],points[i+1],c);}
 // Outline of a polygon as thin ribbons (the 2D version stroked a 1px edge).
 function outline(points,col,px=1){for(let i=0;i<points.length;i++)ribbon(points[i],points[(i+1)%points.length],px/scale,col);}
 // A line of world width `width`, turned to face the viewer.
 function ribbon(p,q,width,col){
  const c=typeof col==='string'?parseColor(col):col;
  const d=[q[0]-p[0],q[1]-p[1],q[2]-p[2]];
  let sx=d[1]*view.z-d[2]*view.y,sy=d[2]*view.x-d[0]*view.z,sz=d[0]*view.y-d[1]*view.x;
  const n=Math.hypot(sx,sy,sz);if(n<1e-9)return;
  const half=Math.max(width,1/scale)/2/n;sx*=half;sy*=half;sz*=half;
  const a=[p[0]-sx,p[1]-sy,p[2]-sz],b=[p[0]+sx,p[1]+sy,p[2]+sz],e=[q[0]+sx,q[1]+sy,q[2]+sz],f=[q[0]-sx,q[1]-sy,q[2]-sz];
  tri(a,b,e,c);tri(a,e,f,c);
 }
 // Soft contact shadow on the floor: alpha fades from the centre to the rim.
 function shadow(x,y,z,rx,rz,alpha){
  const inner=[...parseColor('#100e0b').slice(0,3),alpha],outer=[...parseColor('#12100c').slice(0,3),0];
  const n=24,ctr=[x,y,z];
  for(let i=0;i<n;i++){
   const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;
   const pa=[x+rx*Math.cos(a),y,z+rz*Math.sin(a)],pb=[x+rx*Math.cos(b),y,z+rz*Math.sin(b)];
   const ma=[x+rx*.55*Math.cos(a),y,z+rz*.55*Math.sin(a)],mb=[x+rx*.55*Math.cos(b),y,z+rz*.55*Math.sin(b)];
   const mid=[inner[0],inner[1],inner[2],alpha*.55];
   triColors(ctr,ma,mb,inner,mid,mid);triColors(ma,pa,pb,mid,outer,outer);triColors(ma,pb,mb,mid,outer,mid);
  }
 }
 // Shaded sphere: lit colour c1 on the side facing the light, c2 away from it.
 const sphereLight=new THREE.Vector3();
 function sphere(x,y,z,r,c1,c2,ratio=1){
  const A=parseColor(c1),B=parseColor(c2);
  sphereLight.copy(up).multiplyScalar(.62).addScaledVector(right,-.42).addScaledVector(view,-.66).normalize();
  const rows=8,cols=14,pts=[];
  for(let i=0;i<=rows;i++){const t=i/rows*Math.PI,row=[];
   for(let j=0;j<=cols;j++){const p=j/cols*Math.PI*2,nx=Math.sin(t)*Math.cos(p),ny=Math.cos(t),nz=Math.sin(t)*Math.sin(p);
    const k=Math.max(0,Math.min(1,(nx*sphereLight.x+ny*sphereLight.y+nz*sphereLight.z)*.6+.45));
    row.push([[x+r*nx,y+r*ny*ratio,z+r*nz],[B[0]+(A[0]-B[0])*k,B[1]+(A[1]-B[1])*k,B[2]+(A[2]-B[2])*k,1]]);}
   pts.push(row);}
  for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
   const a=pts[i][j],b=pts[i+1][j],c=pts[i+1][j+1],d=pts[i][j+1];
   triColors(a[0],b[0],c[0],a[1],b[1],c[1]);triColors(a[0],c[0],d[0],a[1],c[1],d[1]);
  }
 }
 function ring(x,y,z,r,col,px=1.3){const n=28;for(let i=0;i<n;i++){const a=i/n*Math.PI*2,b=(i+1)/n*Math.PI*2;ribbon([x+r*Math.cos(a),y,z+r*Math.sin(a)],[x+r*Math.cos(b),y,z+r*Math.sin(b)],px/scale,col);}}
 function glow(x,y,z,radius,col){
  const c=parseColor(col),s=glowSprite(glowCount++);
  s.visible=true;s.position.set(x,y,z);s.scale.set(radius*2,radius*2,1);
  s.material.color.setRGB(c[0],c[1],c[2],THREE.SRGBColorSpace);s.material.opacity=c[3];
 }
 // Faces of a mesh, flat-lit in world space (light from above, left and in front of the viewer).
 const L=new THREE.Vector3();
 function litMesh(vertices,faces,palette,lighting){
  L.copy(up).multiplyScalar(.65).addScaledVector(right,-.32).addScaledVector(view,-.38).normalize();
  for(const [i,j,k,idx] of faces){
   const a=vertices[i],b=vertices[j],c=vertices[k];if(!a||!b||!c)continue;
   const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
   let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const nn=Math.hypot(nx,ny,nz);if(nn<1e-12)continue;
   nx/=nn;ny/=nn;nz/=nn;
   // Face the viewer, so a reversed triangle is still lit like its neighbours.
   if(nx*view.x+ny*view.y+nz*view.z>0){nx=-nx;ny=-ny;nz=-nz;}
   const light=(.78+Math.max(0,nx*L.x+ny*L.y+nz*L.z)*.44)*lighting;
   const p=palette[idx]??palette[0];
   tri(a,b,c,[Math.min(255,p[0]*light)/255,Math.min(255,p[1]*light)/255,Math.min(255,p[2]*light)/255,1]);
  }
 }
 function video(el,corners){
  if(el!==videoEl){videoMat.map?.dispose();videoMat.map=el?new THREE.VideoTexture(el):null;if(videoMat.map)videoMat.map.colorSpace=THREE.SRGBColorSpace;videoMat.needsUpdate=true;videoEl=el;}
  if(!el)return;
  const a=videoGeo.attributes.position;corners.forEach((p,i)=>a.setXYZ(i,p[0],p[1],p[2]));a.needsUpdate=true;
  videoMesh.visible=true;
 }
 function render(){
  solid.finish();clear.finish();
  for(let i=glowCount;i<glows.length;i++)glows[i].visible=false;
  for(let i=markCount;i<marks.length;i++)marks[i].visible=false;
  renderer.render(scene,camera);
 }
 return {scene,setLighting,resize,setOrbit,setEye,project,screenBounds,groundAt,begin,poly,outline,ribbon,shadow,sphere,ring,glow,mark,litMesh,video,render,
  get scale(){return scale;},get viewDir(){return view;},renderer};
}
