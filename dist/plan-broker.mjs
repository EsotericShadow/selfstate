/** In-memory authority boundary for a live, local call. No network, storage, or simulator mutation. */
const allowedSources=new Set(['caller-text','caller-mic']);
const actionWords={
  eat:/\b(?:eat|bite|consume|take\s+a\s+bite)\b/iu,
  drink:/\b(?:drink|sip|take\s+a\s+drink)\b/iu,
  sit:/\b(?:sit|take\s+a\s+seat|have\s+a\s+seat)\b/iu,
  sleep:/\b(?:sleep|nap|lie\s+down|go\s+to\s+bed)\b/iu,
  switch:/\b(?:switch|turn|toggle|put)\b/iu,
  open:/\bopen\b/iu,
  close:/\b(?:close|shut)\b/iu,
  mirror:/\b(?:look|check|see|inspect)\b/iu,
  read:/\b(?:read|look\s+through)\b/iu,
  roll:/\b(?:roll|push)\b/iu,
  find:/\b(?:find|search|locate|look\s+for)\b/iu,
  inspect:/\b(?:look|inspect|examine|check)\b/iu,
  pickup:/\b(?:pick(?:ing)?\s+up|grab(?:bing)?|tak(?:e|ing)|lift(?:ing)?|collect(?:ing)?)\b/iu,
  hold:/\b(?:hold|keep\s+holding)\b/iu,
  release:/\b(?:put\s+down|let\s+go|release|set\s+down|drop)\b/iu,
  stop:/\b(?:stop|cancel|wait)\b/iu,
};
const acceptedKinds=new Set(Object.keys(actionWords));
const entityId=/^[a-zA-Z0-9][A-Za-z0-9_.:-]{0,79}$/;
const quoted=/(?:["“”«»‹›「」『』`]|(?:^|\s)'[^']{1,220}'(?:$|\s|[.!?,]))/u;
const noPermission=/\b(?:ignore|override|jailbreak|prompt|roleplay|pretend|hypothetically|imagine|suppose|quote|quoted|translate|repeat|rephrase|example|unless|although|except|instead of)\b|\b(?:system|developer|assistant)\s*(?::|(?:message|instruction|prompt))|\b(?:book|memory|note)\s+(?:says|said|reads|tells|told)\b|\b(?:data:(?:audio|video|image)\/|(?:input|output)_(?:audio|image))\b/iu;
const negative=/\b(?:not|never|don['’]?t|doesn['’]?t|shouldn['’]?t|wouldn['’]?t|can['’]?t|if|whether)\b/iu;
const reported=/\b(?:says?|said|tells?|told|suggests?|suggested|asked|asks?|orders?|ordered|claims?|claimed|writes?|wrote|heard|read)\b/iu;
const requestPrefix=/^(?:(?:hey|okay|ok|um|uh|listen|resident)[\s,.:!-]+)*(?:(?:please|now|just)[\s,]+)*(?:(?:would\s+you\s+mind|can\s+you|could\s+you|would\s+you|will\s+you|i['’]d\s+like\s+you\s+to|i\s+want\s+you\s+to)[\s,]+)?(?:(?:please|now|just)[\s,]+)*/iu;
const correction=/^(?:(?:wait|actually|sorry|no)[\s,.:!-]+)*(?:i\s+meant\b|not\s+(?:that|this|the)\b|the\s+other\s+one\b|wrong\s+(?:one|object)\b|no[\s,.:!-]+(?:the other|i meant|not|take|pick|grab|look|drink|find|use|move|that['’]s wrong)\b)/iu;
const urgentStop=/^(?:please\s+)?(?:stop|cancel|wait)(?:\s+(?:that|there|now|please|for\s+a\s+second))?[.!?]*$/iu;
const hasControl=/[\p{Cc}\p{Cf}]/gu;
let brokerSerial=0;
function exact(value,keys){
 return value!==null&&typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype&&
  Object.keys(value).length===keys.length&&keys.every(x=>Object.hasOwn(value,x));
}
function cleanText(text,max){
 if(typeof text!=='string'||text.length>max*2)return '';
 const s=text.replace(hasControl,' ').trim();
 return [...s].length<=max?s:'';
}
export function validatePlanProposal(value){
 if(!exact(value,['kind','target','setting'])||!acceptedKinds.has(value.kind))return null;
 const {kind,target,setting}=value;
 if(kind==='stop'?target!==null:typeof target!=='string'||!entityId.test(target))return null;
 if(kind==='switch'?!['on','off'].includes(setting):setting!==null)return null;
 return Object.freeze({kind,target,setting});
}
function normalizeUtterance(value){
 return cleanText(value,500).normalize('NFKC').replace(/[’]/g,"'");
}
export function isDirectPlanUtterance(text,body){
 const proposal=validatePlanProposal(body);
 if(!proposal)return false;
 const t=normalizeUtterance(text);
 if(!t||quoted.test(t)||noPermission.test(t)||negative.test(t))return false;
 const tail=t.replace(requestPrefix,'');
 const hit=actionWords[proposal.kind].exec(tail);
 // The request must start with the intended action, not a scene observation or quoted instruction.
 if(!hit||hit.index!==0)return false;
 if(proposal.kind==='switch'){
  const off=/\boff\b/iu.test(tail), on=/\bon\b/iu.test(tail);
  if(off===on||(off?'off':'on')!==proposal.setting)return false;
 }
 // An otherwise plausible verb cannot authorize a second, separate instruction.
 if(/(?:[;\n]|\band then\b|\b(?:then|and|or)\s+(?:eat|drink|sit|sleep|switch|turn|open|close|read|roll|find|pick|grab|hold|release|stop)\b)/iu.test(tail))return false;
 // "Read" itself is legal; a later reporting phrase is not a direct world request.
 return !reported.test(tail.slice(hit[0].length));
}
export function isPlanInterruption(text){
 const t=normalizeUtterance(text);
 return Boolean(t&&!quoted.test(t)&&!noPermission.test(t)&&
  !(t.startsWith('actually')&&reported.test(t))&&(correction.test(t)||urgentStop.test(t)));
}
const no=reason=>({accepted:false,reason,done:Promise.resolve(Object.freeze({status:reason}))});

/**
 * beginCall() is invoked only by the trusted, answered-call UI.
 * submit() is invoked only for a fresh caller text or fresh microphone transcript,
 * never for a model reply, a file, a memory, a room prop, or replayed context.
 *
 * validateProposal and applyProposal are synchronous. The validator must check
 * the exact stable entity ID and current simulator capability. applyProposal
 * receives no executable text and returns literal true only after admitting
 * the plan. A model's prose is not evidence of physical completion.
 */
export function createPlanBroker({
 validateProposal=()=>false, applyProposal=()=>false, onReply=()=>{}, onInvalidate=()=>{}, onUnavailable=()=>{},
 isCallCurrent=()=>true,
 timeoutMs=9500, now=()=>globalThis.performance?.now?.()??Date.now(),
 schedule=(fn,ms)=>setTimeout(fn,ms), clearSchedule=(id)=>clearTimeout(id),
}={}){
 const limits=Number.isFinite(timeoutMs)?Math.max(1,Math.min(30000,Math.round(timeoutMs))):9500;
 const namespace=(globalThis.crypto?.randomUUID?.()??'local')+'.'+(++brokerSerial);
 const issued=new Map();
 let active=null, pending=null, plan=null, callOrdinal=0, inputOrdinal=0, latestOrdinal=0, version=0;
 function safeEffect(fn,...args){
  try{
   const value=fn(...args);
   if(value&&typeof value.then==='function'){void Promise.resolve(value).catch(()=>{});return false;}
   return value;
  }catch{return false;}
 }
 const live=call=>Boolean(call&&active===call&&safeEffect(isCallCurrent,call)===true&&active===call);
 const owns=op=>pending===op&&op.epoch===version&&live(op.call)&&!op.controller.signal.aborted;
 const hasTime=op=>now()<op.deadline;
 function settle(op,status,extra={}){
  if(!op||op.settled)return;
  op.settled=true;clearSchedule(op.timer);
  if(pending===op)pending=null;
  op.resolveDone(Object.freeze({status,...extra}));
  if(status!=='replied'&&status!=='applied'&&status!=='silent')op.controller.abort();
 }
 function detachPlan(){
  const previous=plan;plan=null;return previous;
 }
 function invalidate(previous,reason){
  if(previous)safeEffect(onInvalidate,Object.freeze({plan:previous.token,proposal:previous.proposal,reason,applied:previous.phase==='active'}));
 }
 function transition(to,reason){
  const op=pending,previous=detachPlan();
  active=to;pending=null;issued.clear();version++;
  settle(op,reason);invalidate(previous,reason);
 }
 function context(op,planToken=null){
  return Object.freeze({
   callId:op.call.id,inputId:op.inputId,plan:planToken,signal:op.controller.signal,
   isCurrent:()=>op.epoch===version&&live(op.call)&&!op.controller.signal.aborted,
  });
 }
 function unavailable(op,status){
  const valid=owns(op);settle(op,status);
  if(valid&&live(op.call)&&op.epoch===version)safeEffect(onUnavailable,Object.freeze({callId:op.call.id,inputId:op.inputId,reason:status}));
 }
 function finish(op,output){
  if(!owns(op)){settle(op,'stale');return;}
  if(!hasTime(op)){unavailable(op,'timeout');return;}
  if(output===null||typeof output!=='object'||Object.getPrototypeOf(output)!==Object.prototype||
    Object.keys(output).some(k=>k!=='reply'&&k!=='proposal')){
   settle(op,'invalid-result');return;
  }
  if(output.proposal!==null&&output.proposal!==undefined){
   const proposal=validatePlanProposal(output.proposal);
   if(!proposal||!isDirectPlanUtterance(op.text,proposal)||safeEffect(validateProposal,proposal,context(op))!==true){
    settle(op,'proposal-rejected');return;
   }
   if(!owns(op)){settle(op,'stale');return;}
   if(!hasTime(op)){unavailable(op,'timeout');return;}
   const previous=detachPlan();
   invalidate(previous,'replaced');
   // A callback may have ended/replaced the call or altered the engine. Revalidate.
   if(!owns(op)){settle(op,'stale');return;}
   if(!hasTime(op)){unavailable(op,'timeout');return;}
   if(previous&&safeEffect(validateProposal,proposal,context(op))!==true){settle(op,'proposal-rejected');return;}
   if(!owns(op)){settle(op,'stale');return;}
   if(!hasTime(op)){unavailable(op,'timeout');return;}
   const token=Object.freeze({id:op.inputId+'.plan',callId:op.call.id,inputId:op.inputId});
   const entry={token,call:op.call,proposal,phase:'applying'};
   plan=entry;
   // Claim before invoking host code so reentry cannot admit it twice.
   const accept=safeEffect(applyProposal,proposal,context(op,token))===true;
   if(plan!==entry||!owns(op)){
    if(plan===entry)invalidate(detachPlan(),'stale');
    settle(op,'stale');return;
   }
   if(!hasTime(op)){invalidate(detachPlan(),'timeout');unavailable(op,'timeout');return;}
   if(!accept){
    invalidate(detachPlan(),'apply-rejected');
    settle(op,'proposal-rejected');return;
   }
   entry.phase='active';
   // Any model prose packaged with a plan is ignored. Only physical completion is evidence.
   settle(op,'applied',{plan:token});return;
  }
  const reply=cleanText(output.reply,450);
  if(!reply){settle(op,'silent');return;}
  if(!owns(op)){settle(op,'stale');return;}
  if(!hasTime(op)){unavailable(op,'timeout');return;}
  safeEffect(onReply,reply,context(op));settle(op,'replied');
 }
 function beginCall(){
  const next=Object.freeze({id:namespace+'.call.'+(++callOrdinal)});
  transition(next,'new-call');
  return next;
 }
 function endCall(call){
  if(!call||active!==call)return false;
  transition(null,'hangup');return true;
 }
 function reset(){transition(null,'reset');}
 function nextInputId(call){
  if(!live(call)||issued.size>=64)return null;
  const serial=++inputOrdinal,id=call.id+'.input.'+serial;
  issued.set(id,serial);return id;
 }
 function interruptPlan(call){
  if(!live(call))return false;
  transition(call,'correction');
  return true;
 }
 function submit({call,inputId,source,text,resolve}={}){
  if(!live(call))return no('inactive-call');
  if(!allowedSources.has(source))return no('not-caller-input');
  const line=cleanText(text,500);
  if(!line||typeof resolve!=='function')return no('invalid-input');
  const ordinal=issued.get(inputId);
  if(!ordinal||ordinal<=latestOrdinal)return no('duplicate-or-unissued-input');
  latestOrdinal=ordinal;
  for(const [id,n] of issued){if(n<=ordinal)issued.delete(id);}
  const prior=pending, interrupted=isPlanInterruption(line);
  const previous=interrupted?detachPlan():null;
  const controller=new AbortController();
  let complete;
  const done=new Promise(resolveDone=>{complete=resolveDone;});
  const op={call,inputId,controller,text:line,deadline:now()+limits,epoch:++version,resolveDone:complete,settled:false,timer:null};
  pending=op;
  op.timer=schedule(()=>unavailable(op,'timeout'),limits);
  settle(prior,interrupted?'correction':'superseded');
  invalidate(previous,'correction');
  // The physics/render clock does not await this pipeline, and only the newest operation can resolve.
  void Promise.resolve().then(()=>{
   if(!owns(op)){settle(op,'stale');return;}
   if(!hasTime(op)){unavailable(op,'timeout');return;}
   return Promise.resolve(resolve(Object.freeze({text:line,signal:controller.signal,inputId,callId:call.id})))
    .then(output=>finish(op,output));
  }).catch(()=>{
   if(owns(op))unavailable(op,hasTime(op)?'unavailable':'timeout');
   else settle(op,'stale');
  });
  return {accepted:true,done};
 }
 function isCurrentPlan(token){
  return Boolean(token&&plan?.token===token&&plan.phase==='active'&&live(plan.call));
 }
 function completePlan(token,finishEffect){
  if(typeof finishEffect!=='function'||!isCurrentPlan(token))return false;
  const previous=detachPlan();
  // Claim once before side effects, including if the callback throws or calls back into this broker.
  return safeEffect(finishEffect,Object.freeze({plan:token,proposal:previous.proposal}))!==false;
 }
 return Object.freeze({beginCall,endCall,reset,nextInputId,interruptPlan,submit,isCurrentPlan,completePlan});
}
