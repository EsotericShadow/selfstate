// His sense of touch, read from the same body you see.
// Receptor fields are patches of the visible outer surface of resident.glb (skin where it shows, the shirt,
// jeans and shoes where they cover him). Each tick the shared rig poses a headless copy of the skeleton
// exactly as the renderer poses the drawn one, the patch triangles are skinned with the same weights, and
// a field fires where its triangles are inside a solid or below the floor. Packets carry no collider identity.
import {Matrix4,Vector3} from './vendor/three/three.core.js';
import {readGLB} from './glb.mjs';
import {headlessSkeleton,createPoser,sanitize,faceShapes,FACE_SHAPES} from './resident-rig.mjs';
import {sceneGeometry} from './body-geometry.mjs';
import {siteXYZ} from './body-map.mjs';

const OUTER=new Set(['Human','Human.male_casualsuit03','Human.shoes01']);
const freeze=Object.freeze,sat=x=>Math.max(0,Math.min(1,x));
const ARM=new Set(['upper-arm','elbow','forearm','wrist','hand.palm','hand.back']);
const DIGIT={1:'thumb',2:'index',3:'middle',4:'ring',5:'little'};

export function createTouchBody(buffer){
 const glb=readGLB(buffer),{json,accessor}=glb;
 const skeleton=headlessSkeleton(glb),poser=createPoser(skeleton);
 const skin=json.skins[0];
 const jointBones=skin.joints.map(i=>skeleton.bones[sanitize(json.nodes[i].name)]);
 const ibm=accessor(skin.inverseBindMatrices),inverse=jointBones.map((_,j)=>new Matrix4().fromArray(ibm,j*16));
 const jointName=skin.joints.map(i=>json.nodes[i].name);
 // Rest-pose joint positions (his own frame; the skeleton was created at rest with an identity holder).
 const restJoint=name=>skeleton.bones[sanitize(name)]?.getWorldPosition(new Vector3());

 // Gather the outer surface.
 const P=[],N=[],J=[],Wt=[],T=[],mat=[],ranges=[],morphs={};
 for(const node of json.nodes){
  if(node.mesh===undefined||!OUTER.has(node.name))continue;
  for(const [pi,prim] of json.meshes[node.mesh].primitives.entries()){
   const base=P.length/3,pos=accessor(prim.attributes.POSITION),nor=accessor(prim.attributes.NORMAL);
   const jo=accessor(prim.attributes.JOINTS_0),we=accessor(prim.attributes.WEIGHTS_0),idx=accessor(prim.indices);
   const material=json.materials[prim.material]?.name??'';
   for(let i=0;i<pos.length/3;i++){
    P.push(pos[i*3],pos[i*3+1],pos[i*3+2]);N.push(nor[i*3],nor[i*3+1],nor[i*3+2]);
    // three.js normalizes skin weights at load and stores them as float32; do exactly the same.
    const w=[we[i*4],we[i*4+1],we[i*4+2],we[i*4+3]],sum=Math.abs(w[0])+Math.abs(w[1])+Math.abs(w[2])+Math.abs(w[3]);
    const k=sum>0?1/sum:0;
    for(let c=0;c<4;c++){J.push(jo[i*4+c]);Wt.push(sum>0?Math.fround(w[c]*k):c===0?1:0);}
    mat.push(material);
   }
   for(let i=0;i<idx.length;i++)T.push(base+idx[i]);
   // Face shapes the sim drives (see faceShapes): keep their vertex offsets, sparse.
   const names=json.meshes[node.mesh].extras?.targetNames??[];
   for(const shape of FACE_SHAPES){
    const k=names.indexOf(shape);if(k<0||!prim.targets?.[k]?.POSITION)continue;
    const d=accessor(prim.targets[k].POSITION),list=morphs[shape]??=[];
    for(let i=0;i<d.length/3;i++)if(d[i*3]||d[i*3+1]||d[i*3+2])list.push(base+i,d[i*3],d[i*3+1],d[i*3+2]);
   }
   ranges.push(freeze({node:node.name,mesh:json.meshes[node.mesh].name,primitive:pi,start:base,count:pos.length/3}));
  }
 }
 const nv=P.length/3,nt=T.length/3;
 const dominant=new Uint16Array(nv);
 for(let v=0;v<nv;v++){let b=0;for(let c=1;c<4;c++)if(Wt[v*4+c]>Wt[v*4+b])b=c;dominant[v]=J[v*4+b];}

 // Back-of-hand direction per side, from the fingernails (nails sit on the back of the fingers).
 const nail={L:new Vector3(),R:new Vector3()};
 for(let v=0;v<nv;v++)if(/fingernail/i.test(mat[v])){const n=jointName[dominant[v]];const S=n.endsWith('.L')?'L':'R';nail[S].add(new Vector3(N[v*3],N[v*3+1],N[v*3+2]));}
 nail.L.normalize();nail.R.normalize();
 const joint={};
 for(const n of ['lowerarm01.L','lowerarm01.R','wrist.L','wrist.R','lowerleg01.L','lowerleg01.R','foot.L','foot.R','finger1-3.L','finger1-3.R'])joint[n]=restJoint(n);

 // Region of a triangle in rest pose: by the bone that moves it, then by where it faces.
 function region(t){
  const a=T[t*3],b=T[t*3+1],c=T[t*3+2];
  const cx=(P[a*3]+P[b*3]+P[c*3])/3,cy=(P[a*3+1]+P[b*3+1]+P[c*3+1])/3,cz=(P[a*3+2]+P[b*3+2]+P[c*3+2])/3;
  const n=new Vector3(N[a*3]+N[b*3]+N[c*3],N[a*3+1]+N[b*3+1]+N[c*3+1],N[a*3+2]+N[b*3+2]+N[c*3+2]).normalize();
  const bone=jointName[dominant[a]],S=bone.endsWith('.L')?'L':bone.endsWith('.R')?'R':cx>=0?'L':'R';
  const side=S==='L'?'left':'right',half=r=>side+'.'+r,p=new Vector3(cx,cy,cz);
  const near=(j,r)=>joint[j+'.'+S]&&p.distanceTo(joint[j+'.'+S])<r;
  if(/fingernail/i.test(mat[a]))return null;
  if(/ears/i.test(mat[a]))return half('ear');
  if(/lips/i.test(mat[a]))return 'face.mouth-chin';
  let m;
  if((m=/^finger(\d)-(\d)\./.exec(bone))){
   const d=DIGIT[m[1]],k=+m[2];
   // Distal segment = fingertip; the proximal segments are named for the joint they bend at.
   return half(d+'.'+(k===3?'tip':d==='thumb'?['cmc','mcp'][k-1]:['mcp','pip'][k-1]));
  }
  if(/^(wrist|metacarpal)/.test(bone))return half(n.dot(nail[S])>0?'hand.back':'hand.palm');
  if(/^lowerarm/.test(bone))return near('lowerarm01',.045)?half('elbow'):near('wrist',.035)?half('wrist'):half('forearm');
  if(/^upperarm/.test(bone))return near('lowerarm01',.045)?half('elbow'):half('upper-arm');
  if(/^(clavicle|shoulder)/.test(bone))return half('shoulder');
  if(/^(foot|toe)/.test(bone)){
   if(n.y<-.55||cy<.022)return half('sole');
   const f=joint['foot.'+S];
   return cz<f.z-.025?half('heel'):cz>f.z+.11?half('toes'):half('foot.top');
  }
  if(/^lowerleg/.test(bone))return cy<.13?half('ankle'):near('lowerleg01',.06)?half(n.z>=0?'knee.front':'knee.back'):half(n.z>=0?'shin':'calf');
  if(/^upperleg/.test(bone))return near('lowerleg01',.06)?half(n.z>=0?'knee.front':'knee.back'):half(n.z>=0?'thigh.front':'thigh.back');
  if(/^neck/.test(bone))return n.z>=0?'neck.front':'neck.back';
  if(cy>1.60){
   if(n.z<-.35)return 'head.back';
   if(cy>1.745)return n.z>.45&&cy<1.765?'face.forehead':'head.scalp';
   if(n.z>.3||cz>.10){
    const a2=Math.abs(cx);
    if(cy>1.722)return 'face.forehead';
    if(cy>1.684&&a2>.014)return half('eye-area');
    if(cy>1.652&&a2<.03)return 'face.nose';
    if(a2<.036&&cy<1.652)return 'face.mouth-chin';
    return half('cheek-jaw');
   }
   return cy>1.70?'head.temple':half('cheek-jaw');
  }
  const front=n.z>.35,back=n.z<-.35;
  if(cy>1.36)return half(front?'chest':back?'upper-back':'ribs');
  if(cy>1.12)return half(front?'abdomen':back?'lower-back':'flank');
  return half(front?'pelvis':'hips-glutes');
 }
 // Receptive fields: patches of one region, finer on fingers and face, coarser on the trunk and legs.
 const cell=r=>/\.(thumb|index|middle|ring|little)\./.test(r)?.012:/hand|face|ear|eye|cheek|wrist/.test(r)?.02:/forearm|elbow/.test(r)?.03:.045;
 const fieldOf=new Int32Array(nt).fill(-1),keys=new Map(),list=[];
 for(let t=0;t<nt;t++){
  const r=region(t);if(!r)continue;
  const a=T[t*3],b=T[t*3+1],c=T[t*3+2],g=cell(r);
  const key=r+'|'+[0,1,2].map(k=>Math.floor((P[a*3+k]+P[b*3+k]+P[c*3+k])/3/g)).join(',');
  if(!keys.has(key)){keys.set(key,list.length);list.push({region:r,tris:[]});}
  fieldOf[t]=keys.get(key);list[keys.get(key)].tris.push(t);
 }
 // Stable numbering: by region, then by position along the body.
 const centroid=f=>{let w=0;const s=[0,0,0];for(const t of f.tris){const a=T[t*3],b=T[t*3+1],c=T[t*3+2];
   const e1=[0,1,2].map(k=>P[b*3+k]-P[a*3+k]),e2=[0,1,2].map(k=>P[c*3+k]-P[a*3+k]);
   const ar=Math.hypot(e1[1]*e2[2]-e1[2]*e2[1],e1[2]*e2[0]-e1[0]*e2[2],e1[0]*e2[1]-e1[1]*e2[0])/2+1e-12;
   for(let k=0;k<3;k++)s[k]+=ar*(P[a*3+k]+P[b*3+k]+P[c*3+k])/3;w+=ar;}return s.map(x=>x/w);};
 for(const f of list)f.rest=centroid(f);
 const order=list.map((f,i)=>i).sort((i,j)=>list[i].region<list[j].region?-1:list[i].region>list[j].region?1:list[j].rest[1]-list[i].rest[1]||list[i].rest[0]-list[j].rest[0]||list[i].rest[2]-list[j].rest[2]);
 const remap=new Int32Array(list.length),counts={};
 const fields=order.map((i,n)=>{remap[i]=n;const f=list[i];counts[f.region]=(counts[f.region]??0)+1;
  // Anchor: the field vertex nearest its centre, used to feel the patch move (approach speed, slip).
  let best=-1,bd=Infinity;for(const t of f.tris)for(let k=0;k<3;k++){const v=T[t*3+k],dd=(P[v*3]-f.rest[0])**2+(P[v*3+1]-f.rest[1])**2+(P[v*3+2]-f.rest[2])**2;if(dd<bd){bd=dd;best=v;}}
  return {id:f.region+'.skin-'+counts[f.region],region:f.region,side:/^(left|right)\./.exec(f.region)?.[1]??null,
   part:f.region.replace(/^(left|right)\./,''),anchor:best,tris:Uint32Array.from(f.tris),
   XYZ:siteXYZ({x:-f.rest[0],y:f.rest[1]-.91,z:f.rest[2]})};});
 for(let t=0;t<nt;t++)if(fieldOf[t]>=0)fieldOf[t]=remap[fieldOf[t]];

 // Culling: triangles grouped by the joint that moves their first vertex, then split into ~4 cm chunks,
 // each with a rest-space bounding sphere. A chunk is only skinned and tested when its sphere, carried by
 // that joint, comes within reach of a solid or the floor (the margin covers blended weights).
 const chunks=[],byKey=new Map(),CH=.04;
 for(let t=0;t<nt;t++){
  if(fieldOf[t]<0)continue;
  const a=T[t*3],j=dominant[a],key=j+'|'+[0,1,2].map(k=>Math.floor(P[a*3+k]/CH)).join(',');
  if(!byKey.has(key)){byKey.set(key,chunks.length);chunks.push({joint:j,tris:[],c:new Vector3(),r:0});}
  chunks[byKey.get(key)].tris.push(t);
 }
 for(const ch of chunks){
  const vs=new Set();for(const t of ch.tris)for(let k=0;k<3;k++)vs.add(T[t*3+k]);
  // Joints that move this chunk (any weight): its contacts can only change when one of these moves.
  const js=new Set();for(const v of vs)for(let c=0;c<4;c++)if(Wt[v*4+c]>0)js.add(J[v*4+c]);
  ch.joints=Uint16Array.from(js);ch.seen=new Float64Array(js.size*16).fill(NaN);ch.notes=[];ch.solids='';
  for(const v of vs)ch.c.add(new Vector3(P[v*3],P[v*3+1],P[v*3+2]));ch.c.multiplyScalar(1/vs.size);
  for(const v of vs)ch.r=Math.max(ch.r,Math.hypot(P[v*3]-ch.c.x,P[v*3+1]-ch.c.y,P[v*3+2]-ch.c.z));
 }
 // Joint-level spheres around their chunks, so most of the body is rejected in one test per joint.
 const groups=new Map();
 for(const ch of chunks){const g=groups.get(ch.joint)??{joint:ch.joint,chunks:[],c:new Vector3(),r:0};g.chunks.push(ch);groups.set(ch.joint,g);}
 for(const g of groups.values()){
  for(const ch of g.chunks)g.c.add(ch.c);g.c.multiplyScalar(1/g.chunks.length);
  for(const ch of g.chunks)g.r=Math.max(g.r,g.c.distanceTo(ch.c)+ch.r);
 }
 const groupList=[...groups.values()];
 // Per-tick skinning, lazily per vertex.
 const M=jointBones.map(()=>new Matrix4()),stamp=new Int32Array(nv).fill(-1),S=new Float64Array(nv*3);
 let frame=0;
 const centre=new Vector3();
 const PM=Float64Array.from(P),influence={};
 // Apply face-shape influences (three.js: morphed = base + sum(influence * offset)).
 function shapeFace(world){
  const want=faceShapes(world);
  if(FACE_SHAPES.every(k=>(influence[k]??0)===(want[k]??0)))return;
  const touched=new Set();for(const k of FACE_SHAPES)for(let i=0;i<(morphs[k]?.length??0);i+=4)touched.add(morphs[k][i]);
  for(const v of touched){PM[v*3]=P[v*3];PM[v*3+1]=P[v*3+1];PM[v*3+2]=P[v*3+2];}
  for(const k of FACE_SHAPES){const w=want[k]??0;influence[k]=w;if(!w)continue;const m=morphs[k]??[];
   for(let i=0;i<m.length;i+=4){const v=m[i];PM[v*3]+=w*m[i+1];PM[v*3+1]+=w*m[i+2];PM[v*3+2]+=w*m[i+3];}}
 }
 function skinned(v){
  if(stamp[v]===frame)return v;
  let x=0,y=0,z=0;const px=PM[v*3],py=PM[v*3+1],pz=PM[v*3+2];
  for(let c=0;c<4;c++){const w=Wt[v*4+c];if(w===0)continue;const e=M[J[v*4+c]].elements;
   x+=w*(e[0]*px+e[4]*py+e[8]*pz+e[12]);y+=w*(e[1]*px+e[5]*py+e[9]*pz+e[13]);z+=w*(e[2]*px+e[6]*py+e[10]*pz+e[14]);}
  S[v*3]=x;S[v*3+1]=y;S[v*3+2]=z;stamp[v]=frame;return v;
 }
 function skinWith(v,mats){
  let x=0,y=0,z=0;const px=PM[v*3],py=PM[v*3+1],pz=PM[v*3+2];
  for(let c=0;c<4;c++){const w=Wt[v*4+c];if(w===0)continue;const e=mats[J[v*4+c]];
   x+=w*(e[0]*px+e[4]*py+e[8]*pz+e[12]);y+=w*(e[1]*px+e[5]*py+e[9]*pz+e[13]);z+=w*(e[2]*px+e[6]*py+e[10]*pz+e[14]);}
  return {x,y,z};
 }
 const state=new WeakMap();
 const MARGIN=.045;

 // Clip a convex polygon against one axis plane (keep side where sign*(p[k]-value) >= 0).
 function clip(poly,k,value,sign){
  const out=[];
  for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length],da=sign*(a[k]-value),db=sign*(b[k]-value);
   if(da>=0)out.push(a);
   if((da>=0)!==(db>=0)){const t=da/(da-db);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]);}
  }
  return out;
 }
 const area=poly=>{let x=0,y=0,z=0;for(let i=1;i+1<poly.length;i++){const a=poly[0],b=poly[i],c=poly[i+1];
  const u=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],v=[c[0]-a[0],c[1]-a[1],c[2]-a[2]];x+=u[1]*v[2]-u[2]*v[1];y+=u[2]*v[0]-u[0]*v[2];z+=u[0]*v[1]-u[1]*v[0];}
  return Math.hypot(x,y,z)/2;};

 function posed(world){
  frame++;
  poser.pose(world);shapeFace(world);
  skeleton.holder.updateMatrixWorld(true);
  for(let j=0;j<M.length;j++)M[j].multiplyMatrices(jointBones[j].matrixWorld,inverse[j]);
 }
 // Everything he touches this tick, as patches of his visible surface.
 function patches(world){
  posed(world);
  const solids=new Map(world.objects.filter(o=>o.solid).map(o=>[o.id,o]));
  const boxes=sceneGeometry(world.objects).filter(b=>solids.has(b.id)).map(b=>{
   const cx=(b.min.x+b.max.x)/2,cz=(b.min.z+b.max.z)/2,yaw=b.yaw??0;
   return {...b,cx,cz,c:Math.cos(yaw),s:Math.sin(yaw),r:Math.hypot(b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z)/2,cy:(b.min.y+b.max.y)/2};
  });
  const hits=new Map();
  const solidKey=boxes.map(b=>b.id+b.min.x+','+b.min.y+','+b.min.z+','+b.max.x+','+b.max.y+','+b.max.z+','+b.c).join(';');
  for(const G of groupList){
   const gc=centre.copy(G.c).applyMatrix4(M[G.joint]),greach=G.r+MARGIN;
   const nearG=boxes.filter(b=>Math.hypot(gc.x-b.cx,gc.y-b.cy,gc.z-b.cz)<b.r+greach);
   if(!nearG.length&&gc.y>=greach)continue;
   for(const g of G.chunks){
   // Unchanged since last tick (same joint matrices, same solids)? Then so are its contacts.
   let same=g.solids===solidKey;
   for(let i=0;same&&i<g.joints.length;i++){const e=M[g.joints[i]].elements;for(let k=0;k<16;k++)if(e[k]!==g.seen[i*16+k]){same=false;break;}}
   if(same){for(const n of g.notes)note(hits,...n);continue;}
   for(let i=0;i<g.joints.length;i++)g.seen.set(M[g.joints[i]].elements,i*16);
   g.solids=solidKey;g.notes=[];
   const c=centre.copy(g.c).applyMatrix4(M[g.joint]),reach=g.r+MARGIN;
   const near=nearG.filter(b=>Math.hypot(c.x-b.cx,c.y-b.cy,c.z-b.cz)<b.r+reach);
   const floor=c.y<reach;
   if(!near.length&&!floor)continue;
   for(const t of g.tris){
    const a=skinned(T[t*3])*3,b0=skinned(T[t*3+1])*3,c0=skinned(T[t*3+2])*3,f=fieldOf[t];
    if(floor&&(S[a+1]<0||S[b0+1]<0||S[c0+1]<0)){
     const poly=clip([[S[a],S[a+1],S[a+2]],[S[b0],S[b0+1],S[b0+2]],[S[c0],S[c0+1],S[c0+2]]],1,0,-1);
     if(poly.length>=3){const n=piece(f,poly,Math.max(...poly.map(p=>-p[1])),{x:0,y:1,z:0},'floor');g.notes.push(n);note(hits,...n);}
    }
    for(const b of near){
     // Into the box's own axes (same convention as the reach solver's oriented boxes).
     const ax=b.cx+b.c*(S[a]-b.cx)+b.s*(S[a+2]-b.cz),az=b.cz-b.s*(S[a]-b.cx)+b.c*(S[a+2]-b.cz);
     const bx=b.cx+b.c*(S[b0]-b.cx)+b.s*(S[b0+2]-b.cz),bz=b.cz-b.s*(S[b0]-b.cx)+b.c*(S[b0+2]-b.cz);
     const cx=b.cx+b.c*(S[c0]-b.cx)+b.s*(S[c0+2]-b.cz),cz=b.cz-b.s*(S[c0]-b.cx)+b.c*(S[c0+2]-b.cz);
     const ay=S[a+1],by=S[b0+1],cy=S[c0+1];
     if(Math.max(ax,bx,cx)<b.min.x||Math.min(ax,bx,cx)>b.max.x||Math.max(ay,by,cy)<b.min.y||Math.min(ay,by,cy)>b.max.y||
        Math.max(az,bz,cz)<b.min.z||Math.min(az,bz,cz)>b.max.z)continue;
     let q=[[ax,ay,az],[bx,by,bz],[cx,cy,cz]];
     for(const [k,key] of [[0,'x'],[1,'y'],[2,'z']]){q=clip(q,k,b.min[key],1);if(!q.length)break;q=clip(q,k,b.max[key],-1);if(!q.length)break;}
     if(q.length<3)continue;
     let deep=-1,normal=null;
     for(const p of q){
      const faces=[[p[0]-b.min.x,-1,0,0],[b.max.x-p[0],1,0,0],[p[1]-b.min.y,0,-1,0],[b.max.y-p[1],0,1,0],[p[2]-b.min.z,0,0,-1],[b.max.z-p[2],0,0,1]];
      let m=faces[0];for(const x of faces)if(x[0]<m[0])m=x;
      if(m[0]>deep){deep=m[0];normal={x:m[1]*b.c-m[3]*b.s,y:m[2],z:m[1]*b.s+m[3]*b.c};}
     }
     const pts=q.map(p=>[b.cx+b.c*(p[0]-b.cx)-b.s*(p[2]-b.cz),p[1],b.cz+b.s*(p[0]-b.cx)+b.c*(p[2]-b.cz)]);
     const n=piece(f,pts,deep,normal,b.id);g.notes.push(n);note(hits,...n);
    }
   }
   }
  }
  return hits;
 }
 // One clipped piece of a field's surface: area, centre, depth, normal and what it is against.
 function piece(f,poly,depth,normal,surface){
  return [f,area(poly)+1e-12,poly.reduce((s,p)=>[s[0]+p[0],s[1]+p[1],s[2]+p[2]],[0,0,0]).map(x=>x/poly.length),depth,normal,surface];
 }
 function note(hits,f,a,c,depth,normal,surface){
  const h=hits.get(f)??{area:0,point:null,depth:-1,normal:null,surface:null};
  h.area+=a;
  // The contact point is on the deepest drawn triangle (its clipped part's centre), so it lies on his skin.
  if(depth>h.depth){h.depth=depth;h.normal=normal;h.surface=surface;h.point=c;}
  hits.set(f,h);
 }

 // Nerve packets for one tick. Pressure, slip and skin temperature; no collider identity, no positions.
 function sense(world,{skipForearm=false}={}){
  const tick=world.step,body=world.body,arm=body.handPose;
  const hits=patches(world);
  const prev=state.get(world)??{skin:new Map(),M:null},next={skin:new Map(),M:prev.M??M.map(()=>new Float64Array(16))};
  const air=Number.isFinite(world.room?.airC)?world.room.airC:22,floorC=Number.isFinite(world.room?.floorC)?world.room.floorC:19;
  const resting=body.pose==='sit'||body.pose==='sleep';
  const reachSide=arm?.phase==='approach'&&(arm.side==='left'||arm.side==='right')?arm.side:null;
  const contacts=[],shown=[];
  const fieldsHit=[...hits.keys()].sort((a,b)=>a-b);
  for(const f of fieldsHit){
   const field=fields[f],h=hits.get(f),activeArm=!!reachSide&&field.side===reachSide&&ARM.has(field.part);
   if(activeArm&&skipForearm)continue;
   // The patch's motion since the last tick: its anchor under this tick's and last tick's bone matrices.
   const v=skinned(field.anchor),p={x:S[v*3],y:S[v*3+1],z:S[v*3+2]};
   const old=prev.M?skinWith(v,prev.M):null,dp=old?{x:p.x-old.x,y:p.y-old.y,z:p.z-old.z}:{x:0,y:0,z:0};
   const n=h.normal,speed=dp.x*n.x+dp.y*n.y+dp.z*n.z;
   const load=h.surface==='floor'||(resting&&(h.surface==='chair'||h.surface==='bed'));
   const depth=activeArm?Math.min(.02,h.depth):h.depth;
   const pressure=load?sat(.20+Math.min(.38,depth*10)):sat(depth/.013+Math.max(0,-speed)*14);
   const slip=old?sat(Math.hypot(dp.x-speed*n.x,dp.y-speed*n.y,dp.z-speed*n.z)*28):0;
   const temp=h.surface==='floor'?floorC:Number.isFinite(world.objects.find(o=>o.id===h.surface)?.temperatureC)?world.objects.find(o=>o.id===h.surface).temperatureC:air;
   const oldSkin=prev.skin.get(f)??32,skin=oldSkin+(Math.min(48,Math.max(1,temp))-oldSkin)*(.035+.09*pressure);
   next.skin.set(f,skin);
   contacts.push(freeze({receptor:field.id,tick,pressure,slip,thermal:Math.max(-1,Math.min(1,(skin-32)/14)),normal:freeze({...n}),activeArm}));
   shown.push(freeze({receptor:field.id,region:field.region,point:freeze([...h.point]),area:h.area,depth:h.depth,surface:h.surface,activeArm}));
  }
  // Skin out of contact drifts back toward body temperature.
  for(const [f,t] of prev.skin)if(!next.skin.has(f)){const k=t+(32-t)*.013;if(Math.abs(k-32)>.05)next.skin.set(f,k);}
  for(let j=0;j<M.length;j++)next.M[j].set(M[j].elements);
  state.set(world,next);debug.set(world,freeze(shown));
  return freeze(contacts);
 }
 const debug=new WeakMap();
 const landmarks=freeze(fields.map(f=>freeze({id:f.id,region:f.region,XYZ:f.XYZ})));
 return freeze({
  sense,landmarks,poser,skeleton,
  fieldCount:fields.length,
  // Simulator-side only: where on his visible surface the last tick's contacts were (world metres).
  lastPatches:world=>debug.get(world)??[],
  // Field triangles as vertex indices into the outer surface, for tests and the inspector.
  field:id=>{const f=fields.find(x=>x.id===id);return f?freeze({id:f.id,region:f.region,tris:[...f.tris].map(t=>[T[t*3],T[t*3+1],T[t*3+2]])}):null;},
  surface:freeze({vertices:nv,triangles:nt,ranges:freeze(ranges)}),
  // Pose for a world state and read one skinned surface vertex (world metres), for tests.
  pose:posed,vertex:v=>{skinned(v);return [S[v*3],S[v*3+1],S[v*3+2]];},
 });
}
