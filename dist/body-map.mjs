import {palmPose} from './hand-rig.mjs';
import {handFrame,handMesh} from './articulated-hand.mjs';

export const SIDE=4096;
export const CENTER=Object.freeze([2048,2048,2048]);
export const CELL_METRES=.001;
export const GRID=Object.freeze({shape:Object.freeze([SIDE,SIDE,SIDE]),center:CENTER,cellMetres:CELL_METRES,spatialAddresses:SIDE**3});
const valid=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
export function siteXYZ(p) {
 if (!valid(p)) throw TypeError('Expected a finite body-relative position');
 const xyz=['x','y','z'].map((k,i)=>Math.round(p[k]/CELL_METRES)+CENTER[i]);
 if(xyz.some(k=>k<0||k>=SIDE)) throw RangeError('Outside body lattice');
 return Object.freeze(xyz);
}
export function anatomy({innerPair=true}={}) {
 const records=[],neutral={x:0,y:0,z:0,yaw:-Math.PI/2,pose:'idle'};
 for(const hand of ['left','right']){
  const mesh=handMesh(handFrame(neutral,hand));
  for(const [id,vertex] of Object.entries(mesh.receptors)){
   const [,digit,part]=id.split('.');
   const core=!part.startsWith(digit==='thumb'?'cmc-':'mcp-');
   if(!innerPair&&!core)continue;
   const [x,y,z]=mesh.vertices[vertex];
   records.push(Object.freeze({id,hand,digit,part,core,XYZ:siteXYZ({x,y:y-.91,z:-z})}));
  }
 }
 if(new Set(records.map(r=>r.XYZ.join(','))).size!==records.length) throw Error('Duplicate sensor coordinates');
 return Object.freeze(records);
}
// Incoming solver contacts are tip-only. Reverse the solver wrist transform to
// find which of the three distal receptors is nearest on the posed fingertip.
export function routeContact(packet,frame){
 if(packet?.link!=='distal'||packet.phase==='end'||packet.hand!==frame?.side||
    !valid(packet.point)||!valid(frame.wrist)||!Number.isFinite(frame.yaw)) return null;
 const pad=palmPose(frame.joints,frame.side)[packet.digit]?.pad;
 if(!pad||!['thumb','index','middle','ring','little'].includes(packet.digit)) return null;
 const x=packet.point.x-frame.wrist.x,z=packet.point.z-frame.wrist.z;
 const localX=z*Math.cos(frame.yaw)-x*Math.sin(frame.yaw);
 const d=localX-pad.x, threshold=packet.digit==='thumb'?.0035:.0025;
 return packet.hand+'.'+packet.digit+'.'+(d<-threshold?'tip-left':d>threshold?'tip-right':'tip');
}
export class TactileMap{
 #sites;#latest=new Map();#sequence=0;
 constructor(options){this.#sites=new Map(anatomy(options).map(x=>[x.id,x]));}
 get size(){return this.#sites.size;}
 has(id){return this.#sites.has(id);}
 site(id){return this.#sites.get(id)??null;}
 read(id){return this.#latest.get(id)??null}
 stimulate(id,{tick,pressure,slip=0,comfort=0,source='fixture'}={}){
  if(!this.#sites.has(id)) throw RangeError('Unknown receptor');
  const unit=x=>Number.isFinite(x)&&x>=0&&x<=1;
  if(!Number.isSafeInteger(tick)||tick<0||![pressure,slip,comfort].every(unit)||!['fixture','solver'].includes(source))
   throw TypeError('Expected a tick and normalized sensory channels');
  const last=this.#latest.get(id);
  if(last&&tick<last.N) throw RangeError('Out-of-order sensory update');
  const B=clamp(Math.max((pressure-.65)/.35,(slip-.8)/.2),0,1);
  const A=B===0?comfort*pressure:0;
  const {XYZ}=this.#sites.get(id);
  const record=Object.freeze({cell:id,sequence:++this.#sequence,X:XYZ[0],Y:XYZ[1],Z:XYZ[2],
    N:tick,M:'sensed',O:null,A,B,C:null,source,pressure,slip,
    signal:B>0?'pain-like':A>0?'pleasure-like':'indifferent'});
  this.#latest.set(id,record);
  return record;
 }
 ingest(packet,frame){
  const id=routeContact(packet,frame);
  if(id===null||!this.#sites.has(id)) return null;
  const v=packet.relativeTangentialVelocityMps;
  if(!valid(v)||!Number.isFinite(packet.normalImpulseNs)||packet.normalImpulseNs<0||!Number.isFinite(packet.dt)||packet.dt<=0) return null;
  // These normalization constants are provisional simulation tuning, not tissue thresholds.
  return this.stimulate(id,{tick:packet.tick,pressure:clamp(packet.normalImpulseNs/packet.dt/40,0,1),
    slip:clamp(Math.hypot(v.x,v.y,v.z)/.5,0,1),source:'solver'});
 }
}
