import test from 'node:test';
import assert from 'node:assert/strict';
import {emitRoomOptics,ROOM_OPTICS_CHANNELS} from './dist/room-optics.mjs';
import {Interior,decodeRetina} from './dist/perception.mjs';

const item=(id,x,z=0,over={})=>({id,x,z,y:0,w:.3,l:.3,h:2,available:true,visible:true,held:false,...over});
const world=(objects,lamp=true,body={})=>({body:{x:0,y:0,z:0,yaw:0,headYaw:0,headPitch:0,...body},room:{lamp},objects});
const center=Math.floor(ROOM_OPTICS_CHANNELS/2);

test('fixed rays carry quantized local optical evidence, not world identities or exact positions',()=>{
 const a=item('secret-internal-id',2.055,0,{label:'A secret label',material:'tag',revision:9,instance:14});
 const b={...a,id:'something-else',label:'Other label',material:'different',instance:23};
 const result=emitRoomOptics(world([a]));
 assert.equal(result.length,49);
 assert.deepEqual(result,emitRoomOptics(world([b])));
 assert.deepEqual(Object.keys(result[center]).sort(),['bearing','depth','elevation','light','visible']);
 assert.equal(result[center].visible,true);
 assert.equal(result[center].bearing,0);
 assert.equal(result[center].depth,1.8);
 assert.ok(Object.isFrozen(result)&&Object.isFrozen(result[center]));
});

test('covered-object paired fixtures agree before true line of sight and diverge only on reveal',()=>{
 const cover=item('blocker',1.25,0,{w:.25,l:1.74,h:3.4});
 const a=item('different-hidden-id-a',2.11),b=item('different-hidden-id-b',2.67);
 const blockedA=emitRoomOptics(world([cover,a]));
 const blockedB=emitRoomOptics(world([b,cover]));
 assert.deepEqual(blockedA,blockedB);
 const storeA=new Interior(),storeB=new Interior();
 const storedA=storeA.vision(blockedA,1),storedB=storeB.vision(blockedB,1);
 assert.deepEqual(storedA,storedB);
 assert.equal(storeA.lastSeen(center,2).status,'last-seen');
 assert.equal(storeA.lastSeen(center,122),null);
 const revealedA=emitRoomOptics(world([a])),revealedB=emitRoomOptics(world([b]));
 assert.notEqual(revealedA[center].depth,revealedB[center].depth);
 const visibleA=storeA.vision(revealedA,3).find(r=>r.channel===center);
 const visibleB=storeB.vision(revealedB,3).find(r=>r.channel===center);
 assert.notDeepEqual(visibleA.xyz,visibleB.xyz);
 assert.ok(Math.abs(visibleA.xyz[2]-(a.x-.15-.087))>.001,'estimated depth is not the copied hit range');
});

test('sealed contents cannot emit through stale truth-side visible flags',()=>{
 const container=item('cabinet',1.6,0,{kind:'cabinet',w:.35,l:.92,h:2.2,open:false});
 const contained=item('concealed',.9,0,{contained:container.id,visible:true});
 const one=emitRoomOptics(world([container]));
 const two=emitRoomOptics(world([container,contained]));
 assert.deepEqual(one,two);
 const opened=emitRoomOptics(world([{...container,open:true},contained]));
 assert.ok(opened[center].depth<one[center].depth);
});

test('darkness and head pose change optical evidence even when scene truth is unchanged',()=>{
 const objects=[item('front',3,0)];
 const bright=emitRoomOptics(world(objects,true));
 const dim=emitRoomOptics(world(objects,false));
 assert.ok(bright[center].visible);
 assert.equal(dim[center].visible,false);
 assert.ok(!decodeRetina(dim).some(r=>r.channel===center));
 const a=emitRoomOptics(world(objects,true,{yaw:-Math.PI/2,headYaw:0}));
 assert.equal(a[center].visible,false);
 const b=emitRoomOptics(world(objects,true,{yaw:0,headPitch:-.45}));
 assert.equal(b[center].visible,true); // near ground-side return
 assert.notEqual(b[center].depth,bright[center].depth);
});

test('rigid rotation of eye and equal-width fixture does not leak global yaw or position',()=>{
 const a=emitRoomOptics(world([item('fixture',2.055)],true));
 const b=emitRoomOptics(world([item('fixture',8,5.055)],true,{x:8,z:3,yaw:Math.PI/2}));
 assert.deepEqual(a,b);
});
