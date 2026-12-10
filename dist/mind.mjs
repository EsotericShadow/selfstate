// Page side of the mind link. Talks only to the local server (serve.mjs), never to OpenAI directly.
// Packets carry what the resident can know: his senses, his body, his intention, his memory and
// his own train of thought. Nothing here decides what he does; the simulation still does that.
export function createMind({base='./api/mind/',fetchImpl=globalThis.fetch?.bind(globalThis)}={}){
 let status={state:'checking',detail:'Checking for the mind server…'}, checking=null, inflight={think:false,reply:false};
 const listeners=new Set();
 const set=next=>{status=next;for(const f of listeners)f(status);};
 async function check(){
  if(checking)return checking;
  checking=(async()=>{
   try{
    const r=await fetchImpl(base+'status',{cache:'no-store'});
    if(r.status===404){set({state:'no-server',detail:'Foreground thoughts and model replies need the mind server. Start the room with node serve.mjs.'});return status;}
    const j=await r.json();
    const d=j.today,of=c=>c==null?'':'/'+c,todayText=d?` Today ${d.calls}${of(d.callCap)} calls, ${d.tokens}${of(d.tokenCap)} tokens.`:'';
    const thoughtsText=j.thoughts===false?' Background thoughts are off on the server (replies still work).':'';
    if(!j.keyFrom)set({state:'no-key',detail:'The mind server is running but found no OpenAI key. See MIND.md.'});
    else if(!j.ready)set({state:'capped',detail:(j.calls>=j.cap?`Model call limit reached for this run (${j.calls}/${j.cap}). Restart the server to continue.`:'Today’s model budget is used up; it resets tomorrow.')+todayText});
    else set({state:'ready',detail:`Mind link ready: ${j.model}, key from ${j.keyFrom}, ${j.calls}${j.cap==null?'':'/'+j.cap} calls this run.`+todayText+thoughtsText,model:j.model,calls:j.calls,cap:j.cap,thoughts:j.thoughts!==false});
   }catch{set({state:'no-server',detail:'Foreground thoughts and model replies need the mind server. Start the room with node serve.mjs.'});}
   finally{checking=null;}
   return status;
  })();
  return checking;
 }
 async function post(kind,packet,timeoutMs){
  if(status.state!=='ready'||inflight[kind])return null;
  // Background thoughts switched off on the server: don't even ask.
  if(kind==='think'&&status.thoughts===false)return null;
  inflight[kind]=true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const r=await fetchImpl(base+kind,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(packet),signal:controller.signal});
   const j=await r.json().catch(()=>({}));
   if(!r.ok){
    if(j.error==='cap-reached'||j.error==='daily-cap'||j.error==='no-key'||j.error==='thoughts-off')void check();
    return null;
   }
   if(status.calls!==undefined)status={...status,calls:status.calls+1,detail:status.detail.replace(/\d+(\/\d+)? calls this run/,(_,cap)=>`${status.calls+1}${cap??''} calls this run`)};
   return j;
  }catch{return null;}
  finally{clearTimeout(timer);inflight[kind]=false;}
 }
 return {
  check,
  get status(){return status;},
  onStatus(f){listeners.add(f);f(status);return()=>listeners.delete(f);},
  think:packet=>post('think',packet,11000).then(j=>j?.thought??null),
  reply:packet=>post('reply',packet,9000).then(j=>j?.reply?{reply:j.reply,evidenceIds:j.evidenceIds??[]}:null),
 };
}

// Plain-word readings of his body signals; levels only, never numbers.
const level=x=>x>=.71?'high':x>=.34?'moderate':'low';
export function bodyWords(s,prev={}){
 const b=s.body??{},a=s.apartment??{},out=[];
 for(const [k,v] of [['thirst',b.thirst],['hunger',b.hunger],['fatigue',b.fatigue],['bladder',a.bladder],['stress',a.stress],['boredom',a.boredom]]){
  if(!Number.isFinite(v))continue;
  const before=prev[k],trend=!Number.isFinite(before)?'steady':v-before>.01?'rising':v-before<-.01?'easing':'steady';
  prev[k]=v;
  if(v>=.3||trend!=='steady')out.push({signal:k,level:level(v),trend});
 }
 return out;
}
