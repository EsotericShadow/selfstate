import {faceNormal,lightField} from './room-lighting.mjs';
// Raycaster is the simulator-side transducer. Its output is only optical
// measurements: no mesh IDs, material codes, exact transforms or phase labels.
import {ANATOMY,eyePose,sceneGeometry} from './body-geometry.mjs';
export const RETINA_WIDTH=4096,RETINA_HEIGHT=4096,OVERVIEW_WIDTH=96,OVERVIEW_HEIGHT=40,FOVEA_SIZE=32;
const W=OVERVIEW_WIDTH,H=OVERVIEW_HEIGHT,N=RETINA_WIDTH,F=FOVEA_SIZE;
const f=Object.freeze;
export const EYE_VIEW_PROFILES=f({moving:f({width:192,height:80,detail:64}),still:f({width:576,height:240,detail:128})});
const sky=[0,0,0,0], floor=[112,101,79,255], wall=[153,139,113,255],ceiling=[143,137,123,255];
const palette={
 table:[168,121,80,255], chair:[129,144,115,255], bed:[216,207,178,255],lamp:[209,177,114,255],
 cabinet:[113,96,68,255],mirror:[135,156,160,255],apple:[210,107,72,255],book:[100,118,97,255],
 water:[174,204,201,83],glass:[176,209,205,70],ball:[165,111,83,255],bathroom:[137,147,138,255],computer:[88,113,114,255]
};
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const center=(min,max)=>[(min.x+max.x)*.5,(min.z+max.z)*.5];
function roomVolumes(world){
 const by=new Map(world.objects.map(o=>[o.id,o]));
 const objects=world.objects.filter(o=>{
  const {visible,available,held}=o;
  if(visible===false||available===false||held)return false;
  let owner=o.contained;const seen=new Set();
  while(owner){
   const parent=by.get(owner);
   if(!parent?.open||parent.visible===false||parent.available===false||parent.held||seen.has(owner))return false;
   seen.add(owner);owner=parent.contained;
  }
  return true;
 });
 return sceneGeometry(objects).map(o=>{
  const k=by.get(o.id)?.kind;
  const rgba=o.part==='tabletop'?palette.table:o.part==='leg'?[128,96,73,255]:palette[k]??[144,141,126,255];
  const hit=box(o.min,o.max,o.yaw??0,rgba);
  if(k==='apple'||k==='ball'){
   hit.shape='sphere';hit.cy=(o.min.y+o.max.y)*.5;
   hit.radius=Math.min(o.max.x-o.min.x,o.max.z-o.min.z,o.max.y-o.min.y)*.5;
  }else if(k==='water'||k==='glass'){
   hit.shape='cylinder';
   hit.radius=Math.min(o.max.x-o.min.x,o.max.z-o.min.z)*.5;
  }
  hit.emitter=k==='lamp';
  return hit;
 });
}
function box(min,max,yaw,rgba){
 const [cx,cz]=center(min,max);
 return {min,max,cx,cz,c:Math.cos(yaw),s:Math.sin(yaw),yaw,rgba};
}
function hitShape(o,x,y,z,dx,dy,dz,limit){
 if(o.shape==='sphere'){
  const rx=x-o.cx,ry=y-o.cy,rz=z-o.cz,b=rx*dx+ry*dy+rz*dz;
  const disc=b*b-(rx*rx+ry*ry+rz*rz-o.radius*o.radius);
  if(disc<0)return Infinity;
  const t=-b-Math.sqrt(disc);
  return t>=.05&&t<limit?t:Infinity;
 }
 if(o.shape==='cylinder'){
  const rx=x-o.cx,rz=z-o.cz,a=dx*dx+dz*dz,b=rx*dx+rz*dz;
  const cc=rx*rx+rz*rz-o.radius*o.radius;
  let best=limit;
  if(a>1e-9&&b*b-a*cc>=0){
   const t=(-b-Math.sqrt(b*b-a*cc))/a,hy=y+dy*t;
   if(t>=.05&&t<best&&hy>=o.min.y&&hy<=o.max.y)best=t;
  }
  if(Math.abs(dy)>1e-8){
   const t=((dy<0?o.max.y:o.min.y)-y)/dy,px=rx+t*dx,pz=rz+t*dz;
   if(t>=.05&&t<best&&px*px+pz*pz<=o.radius*o.radius)best=t;
  }
  return best<limit?best:Infinity;
 }
 return hitBox(o,x,y,z,dx,dy,dz,limit);
}
function hitBox(o,x,y,z,dx,dy,dz,limit){
 if(o.yaw){
  const px=x-o.cx,pz=z-o.cz;
  x=o.cx+px*o.c+pz*o.s;z=o.cz-px*o.s+pz*o.c;
  const ux=dx;dx=ux*o.c+dz*o.s;dz=-ux*o.s+dz*o.c;
 }
 let enter=.05,exit=limit;
 if(Math.abs(dx)<1e-9){if(x<o.min.x||x>o.max.x)return Infinity;}
 else{let a=(o.min.x-x)/dx,b=(o.max.x-x)/dx;if(a>b)[a,b]=[b,a];enter=Math.max(enter,a);exit=Math.min(exit,b);if(exit<enter)return Infinity;}
 if(Math.abs(dy)<1e-9){if(y<o.min.y||y>o.max.y)return Infinity;}
 else{let a=(o.min.y-y)/dy,b=(o.max.y-y)/dy;if(a>b)[a,b]=[b,a];enter=Math.max(enter,a);exit=Math.min(exit,b);if(exit<enter)return Infinity;}
 if(Math.abs(dz)<1e-9){if(z<o.min.z||z>o.max.z)return Infinity;}
 else{let a=(o.min.z-z)/dz,b=(o.max.z-z)/dz;if(a>b)[a,b]=[b,a];enter=Math.max(enter,a);exit=Math.min(exit,b);if(exit<enter)return Infinity;}
 return enter;
}
const angleX=x=>Math.atan((2*(x+.5)/N-1)*Math.tan(ANATOMY.horizontalView));
const angleY=y=>Math.atan((1-2*(y+.5)/N)*Math.tan(ANATOMY.verticalView));
const addressed=(i,extent)=>Math.floor((i+.5)*N/extent);
export function retinalAddress(x,y){
 if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=N||y>=N)throw RangeError('Retinal address outside grid');
 return {bearing:angleX(x),elevation:angleY(y)};
}
export const overviewAddress=(x,y)=>({x:addressed(x,W),y:addressed(y,H)});
const sincos=angle=>f({sin:Math.sin(angle),cos:Math.cos(angle)});
const overview={
 xs:Array.from({length:W},(_,x)=>sincos(angleX(addressed(x,W)))),
 ys:Array.from({length:H},(_,y)=>sincos(angleY(addressed(y,H)))),
 rows:Array.from({length:H},(_,y)=>addressed(y,H))
};
export const pixelAngle=(x,y)=>retinalAddress(addressed(x,W),addressed(y,H));
const tileAxes=(col,row)=>({
 xs:Array.from({length:F},(_,i)=>sincos(angleX(col+i))),
 ys:Array.from({length:F},(_,i)=>sincos(angleY(row+i))),
 rows:Array.from({length:F},(_,i)=>row+i)
});
function buffers(size,withDepth){return f({rgba:new Uint8ClampedArray(size*4),depthCm:withDepth?new Uint16Array(size):null});}
function shade(eye,eyes,boxes,lamp,target,axes,display=false,lights=lightField(boxes,lamp,display,hitShape)){
 const {x,y,z}=eye,yaw=eyes.yaw,pitch=eyes.pitch,c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),cap=7;
 const {rgba,depthCm}=target;
 const {xs,ys,rows}=axes;
 for(let row=0;row<ys.length;row++){
  const {cos:ce,sin:ue}=ys[row];
  for(let col=0;col<xs.length;col++){
   const {sin:saz,cos:caz}=xs[col];
   const right=saz*ce,forward=caz*ce,along=cp*forward-sp*ue;
   const dx=c*along-s*right,dy=sp*forward+cp*ue,dz=s*along+c*right;
   let dist=cap,clr=sky,backD=cap,back=sky,receiver=-1,n=[0,1,0],glow=false;
   const dt=dy<-.0001?-y/dy:Infinity;
   if(dt>=.05&&dt<dist){dist=dt;clr=floor;}
   const roof=dy>.0001?(2.75-y)/dy:Infinity;
   if(roof>=.05&&roof<dist&&Math.abs(x+roof*dx)<=4.12&&Math.abs(z+roof*dz)<=3.13){dist=roof;clr=ceiling;n=[0,-1,0];}
   const wallX=dx>1e-9?(4.12-x)/dx:dx< -1e-9?(-4.12-x)/dx:Infinity;
   const wallZ=dz>1e-9?(3.13-z)/dz:dz< -1e-9?(-3.13-z)/dz:Infinity;
   const wallD=Math.min(wallX,wallZ);
   if(wallD>=.05&&wallD<dist&&y+wallD*dy>=0&&y+wallD*dy<=2.75){
    dist=wallD;clr=wall;n=wallX<wallZ?[-Math.sign(dx),0,0]:[0,0,-Math.sign(dz)];
    const wx=x+wallD*dx,wy=y+wallD*dy;
    if(wallZ<=wallX&&dz<0&&Math.abs(wx+1.48)<.96&&wy>1.12&&wy<2.38){
     const trim=Math.abs(wx+1.48)<.025||Math.abs(wy-1.76)<.02;
     clr=trim?[100,81,62,255]:[143,181,208,255];glow=!trim;
    }
   }
   for(let part=0;part<boxes.length;part++){
    const o=boxes[part];
    const hit=hitShape(o,x,y,z,dx,dy,dz,backD);
    if(hit<dist){backD=dist;back=clr;dist=hit;clr=o.rgba;receiver=part;glow=lamp&&o.emitter&&y+hit*dy>1.44;}
    else if(hit<backD){backD=hit;back=o.rgba;}
   }
   const i=row*xs.length+col,j=i*4;
   if(clr===sky){rgba[j]=rgba[j+1]=rgba[j+2]=rgba[j+3]=0;if(depthCm)depthCm[i]=0;continue;}
   const px=x+dx*dist,py=y+dy*dist,pz=z+dz*dist;
   if(receiver>=0)n=faceNormal(boxes[receiver],px,py,pz);
   const lighting=glow?[1.04,1.02,1]:lights(px,py,pz,n,receiver);
   const lens=clamp((1-dist*.029)*(1-Math.abs(rows[row]/N-.5)*.12),.52,1);
   const illum=lens*Math.max(...lighting);
   const opacity=clr[3]/255;
   let texture=1;
   if(display&&(clr===floor||clr===palette.table)){

    // Material reflectance calculated at the actual hit, not screen-space noise.
    if(clr===floor){
     const line=Math.abs(Math.sin((px+.003*Math.sin(pz*18))*14.0));
     texture=.98-.15*Math.max(0,1-line*20)+.022*Math.sin(px*31.5+pz*1.5)*Math.sin(pz*8.7);
    }else texture=.99+.068*Math.sin(pz*54+Math.sin(px*6)*.6)+.028*Math.sin(pz*134+px*2);
   }
   for(let k=0;k<3;k++){
    const cLinear=(opacity*clr[k]+(1-opacity)*back[k])*lens*lighting[k]*texture;
    rgba[j+k]=display?Math.round(cLinear):Math.round(cLinear/4)*4;
   }
   rgba[j+3]=clr[3];
   if(depthCm)depthCm[i]=Math.max(5,Math.round(dist*100/(illum<.42?25:5))*(illum<.42?25:5));
  }
 }
}
export class BinocularRetina {
 #left;#right;#fineLeft;#fineRight;#depth;#sequence=0;
 constructor({depth=true}={}){
  this.#depth=!!depth;
  this.#left=buffers(W*H,this.#depth);this.#right=buffers(W*H,this.#depth);
  this.#fineLeft=buffers(F*F,this.#depth);this.#fineRight=buffers(F*F,this.#depth);
 }
 capture(world,{fixation={x:N/2,y:N/2}}={}){
  retinalAddress(fixation?.x,fixation?.y);
  const eyes=eyePose(world.body),boxes=roomVolumes(world),lamp=world.room.lamp!==false;
  const col=clamp(fixation.x-F/2,0,N-F),row=clamp(fixation.y-F/2,0,N-F),tile=tileAxes(col,row),lights=lightField(boxes,lamp,false,hitShape);
  shade(eyes.left,eyes,boxes,lamp,this.#left,overview,false,lights);shade(eyes.right,eyes,boxes,lamp,this.#right,overview,false,lights);
  shade(eyes.left,eyes,boxes,lamp,this.#fineLeft,tile,false,lights);shade(eyes.right,eyes,boxes,lamp,this.#fineRight,tile,false,lights);
  // The sample buffers are borrowed until capture() is called again. The
  // overview is a sparse set of addresses, not an upscaled image. Each tile
  // pixel is a fresh ray at a 4096-grid address.
  return f({width:N,height:N,tick:world.step,sequence:++this.#sequence,
   overview:f({width:W,height:H,left:this.#left,right:this.#right}),
   fovea:f({x:col,y:row,width:F,height:F,left:this.#fineLeft,right:this.#fineRight})});
 }
 get bufferBytes(){return (W*H+F*F)*2*(4+(this.#depth?2:0));}
}

// On-demand review display only. Actual raycasts at denser native addresses;
// the resident's regular simulation still uses BinocularRetina.capture().
const axisFor=(width,height)=>({
 xs:Array.from({length:width},(_,i)=>sincos(angleX(addressed(i,width)))),
 ys:Array.from({length:height},(_,i)=>sincos(angleY(addressed(i,height)))),
 rows:Array.from({length:height},(_,i)=>addressed(i,height))
});
const reviewTile=(col,row,size)=>({
 xs:Array.from({length:size},(_,i)=>sincos(angleX(col+i))),
 ys:Array.from({length:size},(_,i)=>sincos(angleY(row+i))),
 rows:Array.from({length:size},(_,i)=>row+i)
});
export class EyeViewRenderer{
 #profiles=new Map();
 capture(world,{fixation={x:N/2,y:N/2},mode='still'}={}){
  retinalAddress(fixation?.x,fixation?.y);
  if(!Object.hasOwn(EYE_VIEW_PROFILES,mode))throw RangeError('Unknown display mode');
  const {width,height,detail}=EYE_VIEW_PROFILES[mode];
  if(!this.#profiles.has(mode))this.#profiles.set(mode,{
   axes:axisFor(width,height),left:buffers(width*height,true),right:buffers(width*height,true),
   fineLeft:buffers(detail*detail,true),fineRight:buffers(detail*detail,true)
  });
  const {axes,left,right,fineLeft,fineRight}=this.#profiles.get(mode);
  const x=clamp(fixation.x-detail/2,0,N-detail),y=clamp(fixation.y-detail/2,0,N-detail),tile=reviewTile(x,y,detail);
  const eyes=eyePose(world.body),boxes=roomVolumes(world),lamp=world.room.lamp!==false,lights=lightField(boxes,lamp,true,hitShape);
  shade(eyes.left,eyes,boxes,lamp,left,axes,true,lights);shade(eyes.right,eyes,boxes,lamp,right,axes,true,lights);
  shade(eyes.left,eyes,boxes,lamp,fineLeft,tile,true,lights);shade(eyes.right,eyes,boxes,lamp,fineRight,tile,true,lights);
  return f({width:N,height:N,mode,overview:f({width,height,left,right}),fovea:f({x,y,width:detail,height:detail,left:fineLeft,right:fineRight})});
 }
}

export function measureRoomLight(world,point,normal){
 return lightField(roomVolumes(world),world.room.lamp!==false,true,hitShape)(point.x,point.y,point.z,normal,-1).slice();
}
