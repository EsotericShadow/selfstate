import assert from 'node:assert/strict';
import test from 'node:test';
import {newLife} from './dist/life.mjs';
import {BinocularRetina,EyeViewRenderer} from './dist/binocular-retina.mjs';
const resident=()=>{const s=newLife({id:'display-proof',createdAt:'2026-12-09T00:00:00Z'});Object.assign(s.body,{x:.80,y:0,z:.04,yaw:-Math.PI/2,headYaw:0,headPitch:-.52,pose:'idle'});return s;};
test('sharp presentation casts 36 times as many real wide-field rays without widening the working retina',()=>{
 const s=resident(),eyes=new BinocularRetina(),display=new EyeViewRenderer();
 const before=eyes.capture(s).overview.left.rgba.slice();
 const frame=display.capture(s);
 assert.equal(frame.width,4096);
 assert.equal(frame.overview.width,576);assert.equal(frame.overview.height,240);
 assert.equal(frame.overview.left.depthCm.length/(96*40),36);
 assert.equal(frame.fovea.left.depthCm.length,128*128);
 assert.equal(eyes.bufferBytes,58368);
 assert.deepEqual(eyes.capture(s).overview.left.rgba,before);
});
test('sharp rays have fine geometry/color variation beyond repeating a coarse pixel',()=>{
 const s=resident(),r=new EyeViewRenderer(),h=r.capture(s),p=h.overview.left;
 const a=p.rgba,colors=new Set();
 for(let y=150;y<156;y++)for(let x=282;x<288;x++){
  const i=(y*h.overview.width+x)*4;colors.add(a.slice(i,i+3).join(','));
 }
 assert.ok(colors.size>3);
 const m=r.capture(s,{mode:'moving',fixation:{x:4095,y:1}});
 assert.equal(m.overview.width,192);assert.equal(m.overview.height,80);
 assert.equal(m.fovea.x,4032);assert.equal(m.fovea.y,0);
});
test('worker transfers independent raster bytes while keeping reusable renderer buffers intact',async()=>{
 const {renderEyeReview}=await import('./dist/eye-view-worker.mjs'),world=resident();
 const a=renderEyeReview({world,fixation:{x:2000,y:2000},serial:1,quality:'moving'});
 const received=structuredClone(a.response,{transfer:a.transfer});
 assert.equal(a.response.view.overview.left.rgba.byteLength,0);
 assert.equal(received.view.overview.left.rgba.byteLength,192*80*4);
 const b=renderEyeReview({world,fixation:{x:2000,y:2000},serial:2,quality:'moving'});
 assert.deepEqual(received.view.overview.left.rgba,b.response.view.overview.left.rgba);
});
