// Behavior is grounded in simulation variables. These are not clinical measures.
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
const stable=raw=>String(raw).replace(/[\r\n\t]+/g,' ').trim();
export function bodySystems(s){
 return s.physiology??=( {oxygen:.97,arousal:.15,lungCapacity:1,breathRate:13,breathDepth:.36,
  inhale:0,effort:0,handStability:1,visualStability:1,lastOutcome:-1,attentionalNarrowing:0,emptyIdle:0} );
}
export function tickBodySystems(s){
 const b=s.body,p=bodySystems(s),pose=b.pose;
 const walk=pose==='walk', drink=pose==='drink',rest=pose==='sleep'||pose==='sit';
 const effort=walk?.53:pose==='roll'||pose==='reach'?.39:drink?.14:rest?.025:.075;
 const demand=.19+effort*.68+b.fatigue*.14;
 const capacity=p.lungCapacity*clamp(1-.21*b.thirst-.12*b.fatigue,.3,1);
 const need=clamp(demand/(.30+capacity*.48));
 p.effort=effort;
 p.breathRate+=(12+26*need-p.breathRate)*.006;
 p.breathDepth+=(.26+.50*need-p.breathDepth)*.009;
 p.inhale=(p.inhale+p.breathRate/(60*60))%1;
 const supply=capacity*(.25+p.breathDepth*.53)*(.8+p.breathRate*.035);
 const equilibrium=clamp(.99+(supply-demand)*1.24,.35,.995);
 p.oxygen+=(equilibrium-p.oxygen)*(equilibrium>p.oxygen?.006:.013);
 if(p.oxygen<.95){const penalty=(.95-p.oxygen);b.energy=clamp(b.energy-penalty*.00026);b.fatigue=clamp(b.fatigue+penalty*.00019);}
 const result=s.cognition?.outcome;
 if(result&&result.tick!==p.lastOutcome){p.lastOutcome=result.tick;if(!result.success)p.arousal=clamp(p.arousal+.12);}
 const equilibriumArousal=clamp(.09+.20*b.thirst+.18*b.hunger+.30*Math.max(0,.96-p.oxygen)-(rest?.11:0));
 p.arousal+=(equilibriumArousal-p.arousal)*.0028;
 p.handStability=clamp(1-.36*b.fatigue-.22*p.arousal-.45*Math.max(0,.96-p.oxygen));
 p.visualStability=clamp(1-.28*b.fatigue-.25*Math.max(0,p.arousal-.55)-.44*Math.max(0,.96-p.oxygen));
 b.handStability=p.handStability;b.visualStability=p.visualStability;
 p.attentionalNarrowing=clamp((p.arousal-.42)*1.30+Math.max(0,.85-p.oxygen));
 b.breath=(.5-.5*Math.cos(p.inhale*Math.PI*2))*p.breathDepth;
 return p;
}
function witness(s){return s.cognition.unseenSignal??=( {received:0,frontier:{voice:.22,echo:.31,self:.47},last:null,evidencedSpeaker:false,askedAt:null,requestedAt:null,questions:0} );}
/** The room never injects the reader's identity, intent, location, or gaze. */
export function receiveWords(s,raw){
 const text=stable(raw).slice(0,250);if(!text)return null;
 const w=witness(s),p=bodySystems(s), first=w.received===0;
 w.received++; w.requestedAt=s.step;w.last={text,tick:s.step,modality:'words',bearing:null,source:null};
 // Multiple distinct linguistically contingent utterances favor an external voice,
 // but even then source identity is not established by text.
 const diverse=w.previous!==text.toLowerCase();w.previous=text.toLowerCase();
 const strength=diverse?.13:.04;
 const next=clamp(w.frontier.voice+strength,0,.83);
 const ratio=(1-next)/Math.max(.12,w.frontier.echo+w.frontier.self);
 w.frontier={voice:next,echo:w.frontier.echo*ratio,self:w.frontier.self*ratio};
 p.arousal=clamp(p.arousal+(first?.24:.055));
 return first?{handled:true,text:'Wait. Where did that come from? I heard words, but I can’t see anyone.'}:null;
}
export function askUnseen(s){
 const w=s.cognition?.unseenSignal;
 if(!w?.received||w.questions>=2||s.action?.kind!=='idle'||s.step-w.requestedAt<135||
  (w.askedAt!==null&&s.step-w.askedAt<1100)||
  (w.questions>=1&&w.received<3))return null;
 w.askedAt=s.step;w.questions++;
 return w.questions===1?'If you can hear me, where are you?':'Are you in the room, or is this happening somewhere I can’t see?';
}
