// Translate an already chosen arm pose into a motor frame. No target selection,
// furniture metadata, or force rules live here. Radians, world metres.
const finite = p => p && [p.x,p.y,p.z].every(Number.isFinite);
const pinch = Object.freeze({
 thumb:Object.freeze({cmcOpposition:35,mcp:22,ip:8}),
 index:Object.freeze({mcp:18,pip:28,dip:12}),
 middle:Object.freeze({mcp:24,pip:37,dip:14}),
 ring:Object.freeze({mcp:30,pip:43,dip:18}),
 little:Object.freeze({mcp:36,pip:48,dip:21})
});
export function residentHandFrames(body){
 const p=body?.handPose;
 if(!p?.ok||!finite(p.wrist)||!finite(p.target)||
    (p.side!=='left'&&p.side!=='right')||
    !['approach','grasp','carry','lift'].includes(p.phase))return [];
 const dx=p.target.x-p.wrist.x,dy=p.target.y-p.wrist.y,dz=p.target.z-p.wrist.z;
 const planar=Math.hypot(dx,dz);
 if(Math.hypot(planar,dy)<.001||!Number.isFinite(body.yaw))return [];
 const yaw=planar>.0001?Math.atan2(dz,dx):body.yaw;
 return [{side:p.side,wrist:{...p.wrist},yaw,pitch:Math.atan2(dy,planar),
  joints:p.phase==='approach'?undefined:pinch}];
}
