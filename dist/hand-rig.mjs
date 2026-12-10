// Local palm coordinates (metres); +z extends toward fingertips, -y curls inward.
// Clamp example rig joint limits. Lengths and transfer functions are provisional.
const cm=0.01;
const names=['index','middle','ring','little'];
const lengths=[[4.3,2.5,1.9],[4.7,3,2.0],[4.45,2.8,1.85],[3.5,2.0,1.6]];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const rad=(n,lo,hi)=>clamp(Number.isFinite(n)?n:0,lo,hi)*Math.PI/180;
export function palmPose(joints={},side='right'){
 const sign=side==='left'?-1:1;
 const xyz=(x,y,z)=>({x:x*sign,y,z});
 const points={};
 for(let d=0;d<4;d++){
  const key=names[d],a=joints[key]??{};
  let x=(-.035+.022*d),y=0,z=.018-(d===3?.009:0),curl=0;
  const splay=rad(a.splay,-16,16);
  const flex=[rad(a.mcp,-12,90),rad(a.pip,0,110),rad(a.dip,0,75)];
  const chain=[xyz(x,y,z)];
  for(let i=0;i<3;i++){
   curl+=flex[i];const span=lengths[d][i]*cm;
   x+=Math.cos(curl)*Math.sin(splay)*span;
   y-=Math.sin(curl)*span;
   z+=Math.cos(curl)*Math.cos(splay)*span;
   chain.push(xyz(x,y,z));
  }
  points[key]={mcp:chain[0],pip:chain[1],dip:chain[2],pad:chain[3]};
 }
 const a=joints.thumb??{},yaw=rad(a.cmcOpposition,0,75),flex=rad(a.mcp,0,54),distal=rad(a.ip,0,77);
 const cmc=xyz(-.046,0,-.013);
 const mcp=xyz(-.046-.022*Math.cos(yaw),-.014*Math.sin(yaw),.013+.018*Math.sin(yaw));
 const ip={x:mcp.x+sign*.032*Math.cos(flex)*Math.sin(yaw-.48),y:mcp.y-.032*Math.sin(flex),z:mcp.z+.032*Math.cos(flex)*Math.cos(yaw-.48)};
 const pad={x:ip.x+sign*.024*Math.cos(flex+distal)*Math.sin(yaw-.48),y:ip.y-.024*Math.sin(flex+distal),z:ip.z+.024*Math.cos(flex+distal)*Math.cos(yaw-.48)};
 return {...points,thumb:{cmc,mcp,ip,pad}};
}
