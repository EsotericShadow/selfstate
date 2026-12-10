// Test helper: load three's GLTFLoader in Node the way the browser does (bare 'three' -> vendored build),
// and read resident.glb with its textures stripped (Node can't decode WebP; geometry and skin are untouched).
import {register} from 'node:module';
import {readFileSync} from 'node:fs';
register('data:text/javascript,'+encodeURIComponent(`const t=${JSON.stringify(new URL('./dist/vendor/three/three.module.js',import.meta.url).href)};export async function resolve(s,c,n){return s==='three'?{url:t,shortCircuit:true}:n(s,c);}`));
export const THREE=await import('./dist/vendor/three/three.module.js');
export const {GLTFLoader}=await import('./dist/vendor/three/addons/loaders/GLTFLoader.js');
export const glbPath=new URL('./dist/models/resident.glb',import.meta.url);
export function glbWithoutTextures(buf=readFileSync(glbPath)){
 const len=buf.readUInt32LE(12),j=JSON.parse(buf.subarray(20,20+len).toString());
 delete j.images;delete j.textures;delete j.samplers;
 for(const m of j.materials??[]){const p=m.pbrMetallicRoughness;if(p){delete p.baseColorTexture;delete p.metallicRoughnessTexture;}delete m.normalTexture;delete m.occlusionTexture;delete m.emissiveTexture;delete m.extensions;}
 for(const k of ['extensionsUsed','extensionsRequired'])if(j[k])j[k]=j[k].filter(e=>!/texture|webp/i.test(e));
 let js=Buffer.from(JSON.stringify(j));js=Buffer.concat([js,Buffer.alloc((4-js.length%4)%4,0x20)]);
 const rest=buf.subarray(20+len),out=Buffer.alloc(20+js.length+rest.length);
 buf.copy(out,0,0,12);out.writeUInt32LE(out.length,8);out.writeUInt32LE(js.length,12);out.writeUInt32LE(0x4E4F534A,16);js.copy(out,20);rest.copy(out,20+js.length);
 return out.buffer.slice(out.byteOffset,out.byteOffset+out.length);
}
