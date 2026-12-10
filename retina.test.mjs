import test from 'node:test';
import assert from 'node:assert/strict';
import {BinocularRetina,OVERVIEW_WIDTH as W,OVERVIEW_HEIGHT as H,RETINA_WIDTH as N} from './dist/binocular-retina.mjs';
import {decodeBinocular,inferPhase} from './dist/retina-decoder.mjs';
import {Interior} from './dist/perception.mjs';
const scene=()=>({step:1,room:{lamp:true},body:{x:0,y:0,z:0,yaw:0,headYaw:0,headPitch:-.4,pose:'idle'},objects:[
 {id:'private-glass-identifier',kind:'water',x:1,z:0,y:1.05,w:.31,l:.31,h:.24,visible:true,available:true},
 {id:'private-apple-identifier',kind:'apple',x:1.3,z:-.56,y:1.0,w:.22,l:.24,h:.28,visible:true,available:true}]});
test('both eyes get independent 40 × 96 RGBA and quantized optional range buffers',()=>{
 const r=new BinocularRetina(),x=r.capture(scene());
 assert.deepEqual([x.width,x.height],[4096,4096]);
 assert.deepEqual([x.overview.width,x.overview.height],[96,40]);
 assert.equal(x.overview.left.rgba.length,4*W*H);assert.equal(x.overview.right.depthCm.length,W*H);
 assert.notEqual(x.overview.left.rgba,x.overview.right.rgba);
 assert.notDeepEqual(x.overview.left.rgba,x.overview.right.rgba);
 assert.notDeepEqual(x.overview.left.depthCm,x.overview.right.depthCm);
 assert.ok(x.overview.left.rgba.some((a,i)=>i%4===3&&a>0&&a<255));
 assert.equal(r.bufferBytes,58368);
 const color=new BinocularRetina({depth:false}).capture(scene());
 assert.equal(color.overview.left.depthCm,null);
 assert.deepEqual(color.overview.left.rgba,x.overview.left.rgba);
});
test('a covered object cannot change the measurements until revealed',()=>{
 const a=scene(),b=scene();
 const block={id:'block',kind:'cabinet',x:1.2,z:0,y:0,w:.8,l:.65,h:2.5,available:true,visible:true,open:false};
 a.objects.push({...block});b.objects.push({...block});
 for(const w of [a,b])w.objects[0].contained='block';
 b.objects[0].z=.17;b.objects[0].visible=true;
 const aa=new BinocularRetina(),bb=new BinocularRetina();
 assert.deepEqual(aa.capture(a).overview.left.rgba,bb.capture(b).overview.left.rgba);
 for(const w of [a,b]){w.objects[0].contained=null;w.objects.at(-1).x=3;}
 assert.notDeepEqual(aa.capture(a).overview.left.rgba,bb.capture(b).overview.left.rgba);
});
test('workspace gets bounded color/range estimates without object IDs, with optional range',()=>{
 const view=new BinocularRetina().capture(scene());
 const decoded=decodeBinocular(view),m=new Interior();
 assert.equal(decoded.length,49);
 assert.ok(decoded.every(a=>!('id' in a)&&!('material' in a)&&a.phase.label==='unknown'));
 assert.ok(m.vision(decoded,0).some(x=>x.rgba&&x.xyz));
 assert.ok(m.broadcast(0)[0].optics.rgba.length===4);
 const colorOnly=new BinocularRetina({depth:false}).capture(scene());
 assert.ok(new Interior().vision(decodeBinocular(colorOnly),0).some(x=>x.rgba&&x.xyz===null));
});
test('phase remains unknown from opacity or a missed ray; separate measured motion tests supply hypotheses',()=>{
 assert.equal(inferPhase({visible:false}).label,'unknown');
 assert.equal(inferPhase({visible:true,surfaceConsistency:1,rgba:[150,170,190,38]}).label,'unknown');
 const phase=(flow,recovery,rigidity,gasResponse=0)=>inferPhase({visible:true,mechanics:{flow,recovery,rigidity,gasResponse}});
 assert.equal(phase(.9,.06,.1).label,'liquid-like');
 assert.equal(phase(.17,.8,.3).label,'gel-like');
 assert.equal(phase(.03,.3,.9).label,'solid-like');
 assert.equal(phase(.9,.03,.03,.91).label,'air-like');
 assert.ok(phase(.9,.06,.1).confidence<.8);
});
test('two borrowed buffers are reused instead of adding a retina-sized record to every tick',()=>{
 const r=new BinocularRetina(),s=scene(),a=r.capture(s);
 s.body.headYaw=.4;s.step++;
 const b=r.capture(s);assert.equal(a.overview.left.rgba,b.overview.left.rgba);
 assert.equal(b.sequence,a.sequence+1);assert.equal(b.tick,2);
});
test('individual cells on the 4096 grid are actually raycast; moving the tile changes optical returns',()=>{
 const r=new BinocularRetina(),s=scene();
 const first=r.capture(s,{fixation:{x:2,y:4093}});
 assert.equal(first.fovea.x,0);assert.equal(first.fovea.y,4064);
 const before=first.fovea.left.rgba.slice();
 const next=r.capture(s,{fixation:{x:2048,y:2048}});
 assert.equal(next.fovea.x,2032);assert.equal(next.fovea.y,2032);
 assert.notDeepEqual(before,next.fovea.left.rgba);
 assert.equal(first.fovea.left.rgba,next.fovea.left.rgba);
 assert.equal(next.fovea.left.rgba.length,32*32*4);
 assert.throws(()=>r.capture(s,{fixation:{x:4096,y:0}}),RangeError);
 assert.equal(N*N,16777216);
});
