import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const url=new URL('./dist/models/resident.glb',import.meta.url);
function gltf(){const f=readFileSync(url),n=f.readUInt32LE(12);return {size:f.length,json:JSON.parse(f.subarray(20,20+n).toString())};}

test('the resident model is a skinned MakeHuman rig with every finger joint',()=>{
 const {json}=gltf(),names=json.nodes.map(n=>n.name);
 assert.equal(json.skins.length,1);
 assert.equal(json.skins[0].joints.length,163);
 for(const side of ['L','R'])for(const b of ['upperarm01','lowerarm01','wrist','upperleg01','lowerleg01','foot','finger1-3','finger2-3','finger3-3','finger4-3','finger5-3'])
  assert.ok(names.includes(`${b}.${side}`),`missing ${b}.${side}`);
 for(const b of ['root','spine01','neck01','head','jaw','eye.L','eye.R'])assert.ok(names.includes(b),'missing '+b);
});

test('his face carries expressions and speech shapes, and nothing ships switched on',()=>{
 const {json}=gltf();
 const body=json.meshes.find(m=>(m.extras?.targetNames??[]).includes('jawOpen'));
 assert.ok(body,'no mesh with face shapes');
 for(const k of ['eyeBlinkLeft','eyeBlinkRight','jawOpen','mouthSmileLeft','browInnerUp','aa_02','p_b_m_21'])assert.ok(body.extras.targetNames.includes(k),'missing '+k);
 assert.ok((body.weights??[]).every(w=>w===0));
});

test('the model stays light enough for the page, and its credits ship with it',()=>{
 assert.ok(gltf().size<12e6);
 assert.ok(existsSync(new URL('./dist/models/CREDITS.txt',import.meta.url)));
 assert.match(readFileSync(new URL('./dist/models/CREDITS.txt',import.meta.url),'utf8'),/Elvaerwyn/);
});
