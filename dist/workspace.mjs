import {ActiveIndex} from './active-index.mjs';
// Sparse typed Cartesian address book, not a dense tensor or a motor controller.
const idOk = s => typeof s === 'string' && /^[a-zA-Z0-9:_./-]{1,96}$/.test(s);
const unit = x => Number.isFinite(x) && x >= 0 && x <= 1;
const integer = x => Number.isSafeInteger(x) && x >= 0;
const bin = x => Math.round(x*20); // 5 cm spatial bin, raw pose remains intact
const local = (p,axis) => p ? bin(p[axis])/20 : null;
const H = p => [p,1-p].reduce((h,q)=>q>0?h-q*Math.log2(q):h,0);
const f = Object.freeze;
const actualKinds = new Set(['observation','outcome']);
const phases=f({observation:0,outcome:0,prediction:1,reflection:2,possibility:3,'body-estimate':4,'hearing-estimate':5});
const salience=(cell) => cell.kind==='reflection'?2:cell.kind==='prediction'?(cell.address.O??0)+cell.address.A+cell.address.B:1;
function verifyInput(event,kind){
 if(!event||!integer(event.tick)||!idOk(event.subject)||!idOk(event.metric))throw TypeError('Invalid event');
 if(event.xyz!=null&&(!Array.isArray(event.xyz)||event.xyz.length!==3||event.xyz.some(x=>!Number.isFinite(x)||!Number.isSafeInteger(bin(x)))))throw TypeError('Invalid coordinate');
 if(!unit(event.benefit??0)||!unit(event.cost??0))throw TypeError('Invalid weight');
 if(actualKinds.has(kind)&&(!idOk(event.source)||typeof event.value!=='boolean'))throw TypeError('Malformed observation');
}
export class Workspace {
 #cells=new Map(); #observed=new Map(); #resolved=new Map(); #associations=new Map(); #output=[];
 #clock=0; #serial=0; #max; #width; #size;
 #body=new Map();#lastTouchTick=-1;
 #sites=new Map();#keys=new Map();#incoming=new Map();
 #active=new ActiveIndex((a,b)=>salience(a)>salience(b)||(salience(a)===salience(b)&&(a.address.N>b.address.N||(a.address.N===b.address.N&&a.sequence>b.sequence))));
 constructor({capacity=4096,broadcastWidth=4,plane=4096}={}){
  if(!Number.isInteger(capacity)||capacity<4||capacity>4096||!Number.isInteger(broadcastWidth)||broadcastWidth<1||broadcastWidth>16)throw TypeError('Invalid bounds');
  if(!Number.isInteger(plane)||plane<32||plane>32768||(plane&(plane-1))!==0)throw TypeError('Plane must be a power of two up to 32768');
  this.#max=capacity;this.#width=broadcastWidth;this.#size=plane;
 }
 #site(xyz){
  const [x,y,z]=xyz.map(bin);const half=this.#size/2;
  if(x < -half || x >= half || z < -half || z >= half || y < -half || y >= half)throw RangeError('Outside spatial address bounds');
  return [x,y,z].join(':');
 }
 at(xyz){
  if(!Array.isArray(xyz)||xyz.length!==3||xyz.some(v=>!Number.isFinite(v)))throw TypeError('Invalid coordinate');
  return [...(this.#sites.get(this.#site(xyz))??[])].map(id=>this.#cells.get(id));
 }
 #evict(old){
  this.#cells.delete(old.id);this.#active.remove(old.id);
  if(old.kind==='sensation'&&this.#body.get(old.receptor)===old)this.#body.delete(old.receptor);
  const key=this.#keys.get(old.id);
  if(key!==undefined){this.#observed.delete(key);this.#keys.delete(old.id);}
  if(old.xyz){
   const k=this.#site(old.xyz),ids=this.#sites.get(k);ids.delete(old.id);
   if(!ids.size)this.#sites.delete(k);
  }
  for(const from of this.#incoming.get(old.id)??[]){
   const es=(this.#associations.get(from)??[]).filter(e=>e.to!==old.id);
   if(es.length)this.#associations.set(from,es);else this.#associations.delete(from);
  }
  for(const e of this.#associations.get(old.id)??[]){
   const ids=this.#incoming.get(e.to);ids?.delete(old.id);if(!ids?.size)this.#incoming.delete(e.to);
  }
  this.#incoming.delete(old.id);this.#associations.delete(old.id);this.#resolved.delete(old.id);
 }
 #put(kind,event,extra={}){
  verifyInput(event,kind);
  if(event.tick<this.#clock)throw RangeError('Out-of-order event');
  const site=event.xyz?this.#site(event.xyz):null;
  this.#clock=event.tick;
  const id='cell:'+ ++this.#serial;
  const cell=f({id,sequence:this.#serial,kind,subject:event.subject,metric:event.metric,episode:event.episode??null,
   xyz:event.xyz?f([...event.xyz]):null,address:f({
    X:local(event.xyz,0),Y:local(event.xyz,1),Z:local(event.xyz,2),N:event.tick,M:phases[kind],
    O:kind==='prediction'?H(extra.probability):null,A:kind==='possibility'?null:event.benefit??0,B:kind==='possibility'?null:event.cost??0,C:kind==='possibility'?event.possibility:null
   }),...extra});
  this.#cells.set(id,cell);this.#active.add(cell);
  if(site!==null){const ids=this.#sites.get(site)??new Set();ids.add(id);this.#sites.set(site,ids);}
  if(this.#cells.size>this.#max)this.#evict(this.#cells.values().next().value);
  return cell;
 }
 observe(event){return this.#actual('observation',event)}
 outcome(event){return this.#actual('outcome',event)}
 #actual(kind,e){
  verifyInput(e,kind);
  if(e.episode!=null&&!idOk(e.episode))throw TypeError('Invalid episode');
  const key=JSON.stringify([e.subject,e.metric,e.episode??null,e.tick,e.source]);
  const prior=this.#observed.get(key);
  if(prior){const c=this.#cells.get(prior);if(c.value!==e.value||c.kind!==kind)throw Error('Contradictory duplicate');return c}
  const optics=e.source==='vision:estimate'&&unit(e.confidence)?
   {confidence:e.confidence,precision:e.precision,optics:e.optics??null}:null;
  const c=this.#put(kind,e,{source:e.source,value:e.value,...optics});this.#observed.set(key,c.id);this.#keys.set(c.id,key);return c;
 }
 predict(event){
  if(!unit(event?.probability)||!integer(event.horizon)||event.horizon<event.tick||!idOk(event.episode))throw TypeError('Prediction requires probability, episode and horizon');
  return this.#put('prediction',event,{probability:event.probability,horizon:event.horizon});
 }
 consider(event){
  if(!idOk(event?.possibility)||event.benefit!=null||event.cost!=null||event.probability!=null||
     (event.episode!=null&&!idOk(event.episode)))throw TypeError('A possibility is an unvalued candidate, not a forecast');
  return this.#put('possibility',event);
 }
 link(from,to,type='related'){
  if(!this.#cells.has(from)||!this.#cells.has(to)||from===to||!['related','derived','evaluates'].includes(type))throw TypeError('Invalid edge');
  const edges=this.#associations.get(from)??[];
  if(!edges.some(e=>e.to===to&&e.type===type)&&edges.length<8){
   this.#associations.set(from,[...edges,f({to,type})]);
   const ids=this.#incoming.get(to)??new Set();ids.add(from);this.#incoming.set(to,ids);
  }
 }
 recall(id){
  return (this.#associations.get(id)??[]).map(e=>f({...e,cell:this.#cells.get(e.to)}));
 }
 compare(prediction,outcome){
  const p=this.#cells.get(prediction),o=this.#cells.get(outcome);
  if(p?.kind!=='prediction'||o?.kind!=='outcome'||p.subject!==o.subject||p.metric!==o.metric||p.episode!==o.episode||
     o.address.N<p.address.N||o.address.N>p.horizon)throw Error('Requires matching prediction and measured outcome');
  if(this.#resolved.has(p.id))throw Error('Prediction already resolved');
  const error=Number(o.value)-p.probability;
  const r=this.#put('reflection',{tick:this.#clock,subject:o.subject,metric:o.metric,episode:o.episode,xyz:o.xyz},{
   prediction:p.id,outcome:o.id,brier:error**2,residual:error,
   // Deliberately authored diagnostics, not hidden model reasoning or a dialogue response.
   text:`I expected ${p.metric} at ${Math.round(p.probability*100)}%. The measurement ${o.value?'did':'did not'} show it.`
  });
  if(this.#cells.has(p.id))this.#resolved.set(p.id,r.id);
  if(this.#cells.has(p.id))this.link(r.id,p.id,'evaluates');
  if(this.#cells.has(o.id))this.link(r.id,o.id,'evaluates');
  this.#output.push(r);if(this.#output.length>this.#max)this.#output.shift();
  return r;
 }
 sense({tick,receptor,region,XYZ,pressure=0,slip=0,thermal=0,comfort=0,source='fixture',confidence=null,precision=null}){
  const valid=typeof receptor==='string'&&receptor.length<=120&&idOk(region)&&Array.isArray(XYZ)&&
    XYZ.length===3&&XYZ.every(n=>integer(n)&&n<4096)&&[pressure,slip,comfort].every(unit)&&
    Number.isFinite(thermal)&&Math.abs(thermal)<=1&&['fixture','solver','body-sensor'].includes(source);
  if(!valid||!integer(tick))throw TypeError('Invalid body sensor sample');
  if(tick<this.#clock)throw RangeError('Out-of-order event');
  const p=this.#body.get(receptor);
  if(p&&(p.region!==region||p.address.X!==XYZ[0]||p.address.Y!==XYZ[1]||p.address.Z!==XYZ[2]))throw Error('Receptor moved in the body atlas');
  const B=Math.max(Math.max(0,(pressure-.65)/.35),Math.max(0,(slip-.80)/.20),Math.max(0,(Math.abs(thermal)-.7)/.3));
  const A=B===0?comfort*pressure:0;
  const strength=Math.max(pressure,slip,Math.abs(thermal),A,B);
  const id='cell:'+ ++this.#serial;
  const cell=f({id,sequence:this.#serial,kind:'sensation',receptor,region,source,pressure,slip,thermal,strength,confidence,precision,
    affect:B>0?'pain-like':A>0?'pleasure-like':'indifferent',
    address:f({frame:'body',X:XYZ[0],Y:XYZ[1],Z:XYZ[2],N:tick,M:'sensed',O:null,A,B,C:null})});
  this.#clock=tick;this.#lastTouchTick=tick;this.#cells.set(id,cell);this.#body.set(receptor,cell);
  if(this.#cells.size>this.#max)this.#evict(this.#cells.values().next().value);
  return cell;
 }
 hearingEstimate(e){
  return this.#put('hearing-estimate',{tick:e.tick,subject:'resident',metric:'auditory-estimate'},{
   bearing:e.bearing,level:e.level,confidence:e.confidence,tone:e.tone
  });
 }
 bodyEstimate(e){
  return this.#put('body-estimate',{tick:e.tick,subject:'resident',metric:'body-estimate'},{
   self:e.self,limb:e.limb,neck:e.neck,efference:e.efference,agreement:e.agreement
  });
 }
 lastSensation(receptor){return this.#body.get(receptor)??null;}
 bodyAttention(tick=this.#clock){
  if(!integer(tick)||tick<this.#clock)throw new RangeError('Cannot attend before the latest tick');
  if(tick-this.#lastTouchTick>=60)return [];
  const winners=new Map(),higher=(a,b)=>a.score>b.score||(a.score===b.score&&a.cell.sequence>b.cell.sequence);
  for(const c of this.#body.values()){
   const age=tick-c.address.N;
   const score=c.strength*Math.max(0,1-age/60);
   if(score<.05)continue;
   const entry={cell:c,score};
   if(!winners.has(c.region)||higher(entry,winners.get(c.region)))winners.set(c.region,entry);
  }
  return [...winners.values()].sort((a,b)=>higher(a,b)?-1:1).slice(0,this.#width).map(f);
 }
 broadcast(tick=this.#clock){
  const touch=this.bodyAttention(tick);
  if(!touch.length)return this.#active.top(this.#width);
  // Strong current sensation can interrupt a forecast; weak contact ranks
  // below a reflection. Newer records break exact ties across modalities.
  const entries=[...this.#active.top(this.#width).map(cell=>({cell,score:salience(cell)})),
    ...touch.map(e=>({cell:e.cell,score:3.2*e.score}))];
  return entries.sort((a,b)=>b.score-a.score||b.cell.sequence-a.cell.sequence).slice(0,this.#width).map(e=>e.cell);
 }
 textSince(cellNumber=0){
  return this.#output.filter(x=>Number(x.id.slice(5))>cellNumber).map(x=>f({channel:'private-reflection',cell:x.id,text:x.text}));
 }
 get count(){return this.#cells.size}
 get stats(){return f({plane:this.#size,addressablePerLayer:this.#size**2,addressableXYZ:this.#size**3,occupied:this.count,locatedSites:this.#sites.size,memoryLimit:this.#max,broadcastLimit:this.#width})}
}
