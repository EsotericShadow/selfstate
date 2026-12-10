// Minimal glTF-binary reader: the JSON chunk and typed views of accessors. No textures, no scene building.
// Used by the simulation to read the resident's skin straight from the same file the renderer draws.
const COMPONENTS={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
const GET={5120:'getInt8',5121:'getUint8',5122:'getInt16',5123:'getUint16',5125:'getUint32',5126:'getFloat32'};
const WIDTH={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
const NORMALIZE={5120:127,5121:255,5122:32767,5123:65535};
export function readGLB(buffer){
 const bytes=buffer instanceof ArrayBuffer?buffer:buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
 const view=new DataView(bytes);
 if(view.getUint32(0,true)!==0x46546C67)throw TypeError('Not a glTF binary');
 let at=12,json=null,bin=null;
 while(at<view.byteLength){
  const length=view.getUint32(at,true),type=view.getUint32(at+4,true);
  if(type===0x4E4F534A)json=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,at+8,length)));
  else if(type===0x004E4942)bin=new Uint8Array(bytes,at+8,length);
  at+=8+length;
 }
 if(!json||!bin)throw TypeError('glTF binary is missing a chunk');
 // Read `count` elements of `width` components from a buffer view (strided), scaling normalized integers.
 function read(bufferView,byteOffset,count,componentType,width,normalized,out){
  const v=json.bufferViews[bufferView],size=COMPONENTS[componentType].BYTES_PER_ELEMENT;
  const stride=v.byteStride??size*width,dv=new DataView(bin.buffer,bin.byteOffset+(v.byteOffset??0)+byteOffset);
  const scale=normalized&&NORMALIZE[componentType]?NORMALIZE[componentType]:1,get=GET[componentType];
  for(let i=0;i<count;i++)for(let k=0;k<width;k++){const x=dv[get](i*stride+k*size,true);out[i*width+k]=scale===1?x:Math.max(x/scale,-1);}
  return out;
 }
 // Accessor as a flat typed array; sparse accessors (morph targets) are expanded over their base.
 function accessor(index,{normalized}={}){
  const a=json.accessors[index],Type=COMPONENTS[a.componentType],width=WIDTH[a.type];
  if(!Type||!width)throw TypeError('Unsupported accessor');
  const norm=!!(normalized||a.normalized);
  const out=new (a.componentType===5126||norm?Float32Array:Type)(a.count*width);
  if(a.bufferView!==undefined)read(a.bufferView,a.byteOffset??0,a.count,a.componentType,width,norm,out);
  if(a.sparse){
   const sp=a.sparse,ix=read(sp.indices.bufferView,sp.indices.byteOffset??0,sp.count,sp.indices.componentType,1,false,new Uint32Array(sp.count));
   const vals=read(sp.values.bufferView,sp.values.byteOffset??0,sp.count,a.componentType,width,norm,new Float32Array(sp.count*width));
   for(let i=0;i<sp.count;i++)for(let k=0;k<width;k++)out[ix[i]*width+k]=vals[i*width+k];
  }
  return out;
 }
 return {json,accessor};
}
