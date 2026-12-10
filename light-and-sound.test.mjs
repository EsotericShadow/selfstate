import assert from 'node:assert/strict';
import test from 'node:test';
import {newLife} from './dist/life.mjs';
import {measureRoomLight,BinocularRetina} from './dist/binocular-retina.mjs';
import {captureBinaural,generateTransient,analyzeBinaural} from './dist/room-hearing.mjs';
import {Interior} from './dist/perception.mjs';

test('the actual tabletop casts a floor shadow while other nearby floor stays lit',()=>{
 const room=newLife(),without=structuredClone(room);
 without.objects=without.objects.filter(o=>o.id!=='table');
 const under={x:1.5,y:.001,z:-1.2},lit={x:2.4,y:.001,z:-.4},n=[0,1,0];
 const shadow=measureRoomLight(room,under,n),clear=measureRoomLight(without,under,n);
 assert.ok(clear[0]-shadow[0]>.40);assert.ok(shadow[0]>.25);
 assert.ok(measureRoomLight(room,lit,n)[0]>shadow[0]);
 const retina=new BinocularRetina(),a=retina.capture(room),before=a.overview.left.rgba.slice();
 assert.notDeepEqual(before,retina.capture(without).overview.left.rgba);
});
test('lamp off leaves window illumination and predicts different color at fixed gaze',()=>{
 const room=newLife(),point={x:-1.48,y:.4,z:-2.77},n=[0,1,0];
 const on=measureRoomLight(room,point,n);
 room.room.lamp=false;
 const off=measureRoomLight(room,point,n);
 assert.ok(off[2]>.4);assert.ok(off[2]>off[0]);assert.ok(on[0]>off[0]);
});
test('hearing stores only approximate perception, not sample buffers or source position',()=>{
 const s=newLife();Object.assign(s.body,{x:0,z:0,yaw:0,headYaw:0});
 s.objects=[];
 const frame=captureBinaural(s,[{position:{x:1.85,y:1.45,z:-1.29},samples:generateTransient('tap',91),gain:.88}]);
 const m=new Interior();
 assert.throws(()=>m.acceptEstimate(frame));
 const result=analyzeBinaural(frame),cell=m.hear({...result,sourceId:'not heard',position:{x:1.85,z:-1.29}},0);
 assert.ok(cell);assert.equal(cell.bearing,'left');
 for(const key of ['sourceId','position','left','right','bearingDeg','arrivalSkewMs'])assert.ok(!Object.hasOwn(cell,key));
 assert.equal(m.hear({heard:false,confidence:0,level:0},1),null);
});
