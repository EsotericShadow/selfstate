// One ordered, ephemeral stream of decoded perceptions. The simulator is a
// producer, never a payload. Cadences differ; age is in simulation ticks.
import {captureBinaural,generateTransient,analyzeBinaural} from './room-hearing.mjs';
import {residentHandFrames} from './resident-hand-input.mjs';
import {BinocularRetina} from './binocular-retina.mjs';
import {decodeBinocular} from './retina-decoder.mjs';
const steps=Object.freeze([generateTransient('knock',17),generateTransient('knock',29)]);
const taps=generateTransient('tap',271), freeze=Object.freeze;
const summary=(tick,count)=>freeze({tick,count});
export function createSensoryStream({interior,dialogue,retina=new BinocularRetina(),monitor=null}){
 let tick=-1,eyes=null,body=null,heard=null,touch=null,recent=[],previous=null,stride=0,foot=0,arm=false,impactAt=-100;
 let handTick=-1,handContacts=[];
 function contacts(s,packets){
  const frames=residentHandFrames(s.body);
  for(const p of packets){
   const f=frames.find(f=>f.side===p.hand);
   if(!f||p.tick!==s.step||p.tick<=tick)continue;
   const a=interior.contact(p,f),c=a&&interior.lastSensation(a.cell);
   if(c){
    if(handTick!==s.step){handTick=s.step;handContacts=[];}
    if(handContacts.length<8)handContacts.push(c);
   }
  }
 }
 function sample(s,frame){
  const t=frame?.tick;
  if(!Number.isSafeInteger(t)||t<0||t<=tick||t!==s.step)throw RangeError('Expected one ordered sensory commit per physics tick');
  tick=t;
  const due=t%9===1, eyeDue=t%18===1, found=handTick===t?handContacts.splice(0):[];
  for(const c of frame.contacts)if(due||c.activeArm)found.push(interior.landmarkContact(c.receptor,c));
  const emitted=[],p=s.body;
  if(previous&&p.pose==='walk'){
   const length=Math.hypot(p.x-previous.x,p.z-previous.z);
   if(length<.25)stride+=length;else stride=0;
   if(stride>=.44){
    stride-=.44;foot^=1;
    const angle=p.yaw??0,side=(foot?1:-1)*.10;
    emitted.push({position:{x:p.x+Math.cos(angle)*side,y:.045,z:p.z-Math.sin(angle)*side},samples:steps[foot],gain:.31});
   }
  }else stride=0;
  previous={x:p.x,z:p.z};
  const impact=frame.contacts.find(c=>c.activeArm&&c.pressure>.32);
  if(impact&&!arm&&t-impactAt>=10&&p.handPose?.elbow&&p.handPose?.wrist){
   const {elbow,wrist}=p.handPose;
   impactAt=t;
   emitted.push({position:{x:(elbow.x+wrist.x)/2,y:(elbow.y+wrist.y)/2,z:(elbow.z+wrist.z)/2},samples:taps,gain:.55*impact.pressure});
  }
  arm=Boolean(impact);
  const wave=emitted.length?captureBinaural(s,emitted,{sampleRate:16000,durationMs:145}):null;
  const audio=wave?interior.hear(analyzeBinaural(wave),t):null;
  if(audio)heard=audio;
  const visual=eyeDue?interior.vision(decodeBinocular(retina.capture(s)),t):undefined;
  if(visual)eyes=summary(t,visual.length);
  const estimate=due?interior.body(frame.self,frame.motorIntent,t):null;
  if(estimate)body=estimate;
  const self=estimate?Object.entries(estimate.self).filter(([,level])=>level!==null).map(([channel,level])=>({channel,level})):undefined;
  if(self){
   const thermal=found.reduce((v,x)=>Math.max(v,Math.abs(x.thermal??0)),0);
   if(thermal>.05)self.push({channel:'temperature',level:thermal});
   if(estimate.limb)self.push({channel:'proprioception',level:estimate.limb.extension});
  }
  const sensed=found.filter(c=>c.strength>=.05).sort((a,b)=>b.strength-a.strength).slice(0,8);
  if(due||sensed.length)touch=summary(t,sensed.length);
  if(visual||self||audio||sensed.length){
   dialogue.observe({tick:t,vision:visual?.slice(0,12),hear:audio?[audio]:undefined,
    touch:due||sensed.length?sensed:undefined,self});
   const channels=[...(visual?['Sight']:[]),...(audio?['Hearing']:[]),...(sensed.length?['Touch']:[]),...(self?['Body']:[])];
   if(channels.length&&(visual||audio||sensed.some(c=>c.region.endsWith('.forearm'))||recent.length===0||t-recent.at(-1).tick>=60)){
    recent.push(freeze({tick:t,channels:freeze(channels),sound:audio?.bearing??null}));
    if(recent.length>12)recent.shift();
   }
  }
  // Optional headphone monitor is a one-way tap after ingestion. Playback
  // availability, device muting and autoplay have no influence on perception.
  if(wave&&monitor)try{monitor(wave);}catch{}
 }
 const read=()=>freeze({tick,eyes,touch,body,heard:heard&&tick-heard.address.N<=90?heard:null,events:freeze([...recent])});
 return freeze({sample,contacts,read});
}
