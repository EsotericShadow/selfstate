import {Workspace} from './workspace.mjs';
import {TactileMap} from './body-map.mjs';
import {SurfaceAtlas} from './surface-atlas.mjs';
import {coupledForecast} from './quantum.mjs';

import {decodeRetina,estimateTouch,estimateBody,estimateHearing,readMotorIntent,isSensoryEstimate} from './room-senses.mjs';
export {decodeRetina} from './room-senses.mjs';
export class Interior {
 tactile;atlas;#landmarks=new Map();#workspace=new Workspace();#seen=new Map();#clock=-1;#lastBody=null;
 constructor(options={}){
  this.tactile=new TactileMap(options);
  this.atlas=options.mesh?new SurfaceAtlas(options.mesh):null;
  for(const p of [...(options.landmarks?.body??[]),...(options.landmarks?.fingers??[])]){
   if(this.#landmarks.has(p.id))throw Error('Duplicate body landmark');
   this.#landmarks.set(p.id,p);
  }
 }
 surfaceContact({face,b,c,tick,pressure,slip,thermal,comfort}){
  if(!this.atlas)throw Error('No body mesh loaded');
  const r=this.atlas.locate(face,b,c);
  return this.#apply(estimateTouch({tick,receptor:r.id,pressure,slip,thermal,comfort,source:'body-sensor'}),r);
 }
 landmarkContact(id,scan){
  return this.acceptEstimate(estimateTouch({...scan,receptor:id,source:'body-sensor'}));
 }
 acceptEstimate(e){return this.#apply(e);}
 #apply(e,atlasSite=null){
  if(!isSensoryEstimate(e))throw TypeError('Expected a sensory estimate, not a simulator record');
  this.#stamp(e.tick);
  if(e.kind==='touch'){
   const r=atlasSite??this.#landmarks.get(e.receptor)??this.tactile.site(e.receptor);
   if(!r||r.id!==e.receptor)throw RangeError('Unknown anatomy landmark');
   const cell=this.#workspace.sense({tick:e.tick,receptor:e.receptor,region:r.region??e.receptor.replace(/-(left|right)$/,''),
    XYZ:r.XYZ,pressure:e.pressure,slip:e.slip,thermal:e.thermal,comfort:e.comfort,source:e.source,
    confidence:e.confidence,precision:e.precision});
   return cell;
  }
  if(e.kind==='hearing')return this.#workspace.hearingEstimate(e);
  if(e.kind==='body'){
   this.#lastBody=this.#workspace.bodyEstimate(e);
   return this.#lastBody;
  }
  throw TypeError('Unknown sensory kind');
 }
 hear(acousticEstimate,tick){
  const percept=estimateHearing(acousticEstimate,tick);
  return percept?this.acceptEstimate(percept):null;
 }
 body(scan,command,tick){
  return this.acceptEstimate(estimateBody(scan,readMotorIntent(command),tick));
 }
 get lastBodyEstimate(){return this.#lastBody;}
 attention(tick){return this.#workspace.bodyAttention(tick);}
 broadcast(tick){return this.#workspace.broadcast(tick);}
 lastSensation(id){return this.#workspace.lastSensation(id);}
 #stamp(tick){
  if(!Number.isSafeInteger(tick)||tick<0||tick<this.#clock)throw RangeError('Expected an ordered simulation tick');
  this.#clock=tick;
 }
 vision(rays,tick){
  const decoded=decodeRetina(rays);this.#stamp(tick);
  for(const e of decoded){
   const cell=this.#workspace.observe({tick,source:'vision:estimate',subject:'retina:'+e.channel,metric:'visible-return',value:true,xyz:e.xyz,confidence:e.confidence,precision:e.precision,optics:e.rgba?Object.freeze({rgba:e.rgba,bearing:e.bearing,elevation:e.elevation,phase:e.phase}):null});
   this.#seen.set(e.channel,Object.freeze({...e,cell:cell.id,tick}));
  }
  return Object.freeze(decoded.map(e=>this.#seen.get(e.channel)));
 }
 lastSeen(channel,tick){
  const e=this.#seen.get(channel);
  if(!e||!Number.isSafeInteger(tick)||tick<e.tick||tick-e.tick>120)return null;
  return Object.freeze({...e,status:tick===e.tick?'perceived':'last-seen',confidence:e.confidence*(1-(tick-e.tick)/121)});
 }
 contact(packet,frame){
  this.#stamp(packet?.tick);
  const s=this.tactile.ingest(packet,frame);
  if(s){
   this.acceptEstimate(estimateTouch({tick:s.N,receptor:s.cell,source:'solver',pressure:s.pressure,slip:s.slip}));
  }
  return s;
 }
 // Plectant remains unvalued. Coupled forecasts and their scoring are separate.
 considerReach(receptor,tick,prior,{coupled=true}={}){
  this.#stamp(tick);
  if(!/^(left|right)\.[a-z]+\.[a-z-]+$/.test(receptor)||!this.tactile.has(receptor))throw TypeError('Unknown tactile receptor');
  const forecast=coupledForecast(prior,{coupled});
  const episode='reach:'+tick+':'+receptor;
  const possible=this.#workspace.consider({tick,subject:receptor,metric:'reach',possibility:'reach:'+receptor});
  this.#link(possible.id,this.#workspace.lastSensation(receptor)?.id);
  const branches=forecast.states.map((metric,i)=>{
   const p=this.#workspace.predict({tick,subject:receptor,metric,episode,probability:forecast.probabilities[i],horizon:tick+120});
   this.#workspace.link(possible.id,p.id,'related');
   return p;
  });
  return Object.freeze({possible,branches:Object.freeze(branches),forecast});
 }
 #link(a,b){if(b)try{this.#workspace.link(a,b,'derived')}catch(e){if(!(e instanceof TypeError))throw e;}}
 related(id){return this.#workspace.recall(id);}
 get stats(){return this.#workspace.stats;}
}
