// Browser-local checkpoint with a previous good copy and a revision claim.
// This is integrity checking, not authentication or cross-device synchronization.
const VERSION=1,MAX_PAYLOAD=300_000;
export function checksum(text){
 let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193);}
 return (h>>>0).toString(16).padStart(8,'0');
}
const wrap=(payload,revision)=>({revision,payload,check:checksum(payload)});
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const field=v=>plain(v)&&Number.isSafeInteger(v.revision)&&v.revision>=0&&typeof v.payload==='string'&&v.payload.length<=MAX_PAYLOAD&&v.check===checksum(v.payload);
function envelope(raw){
 if(!raw||typeof raw!=='string'||raw.length>MAX_PAYLOAD*2+180)return null;
 const b=JSON.parse(raw);
 return plain(b)&&b.journal===VERSION?b:null;
}
export function makeSaveJournal({storage,key,decode,locks=null}){
 let revision=null,readOnly=false,queued=null,pending=null;
 function load(){
  let raw;
  try{raw=storage.getItem(key);}catch{return {kind:'unavailable',state:null};}
  if(!raw){revision=-1;readOnly=false;return {kind:'empty',state:null};}
  try{
   const j=envelope(raw);
   if(j){
    if(field(j.current))try{const state=decode(j.current.payload);revision=j.current.revision;readOnly=false;return {kind:'current',state};}catch{}
    if(field(j.previous))try{const state=decode(j.previous.payload);revision=j.previous.revision;readOnly=true;return {kind:'recovered-read-only',state};}catch{}
    readOnly=true;return {kind:'corrupt',state:null};
   }
   // Migration from the published v3 raw save, preserving identity.
   const state=decode(raw);revision=0;readOnly=false;return {kind:'legacy',state};
  }catch{readOnly=true;return {kind:'corrupt',state:null};}
 }
 function commit(payload){
  if(readOnly||revision===null)return {ok:false,reason:'read-only'};
  try{
   decode(payload);
   const raw=storage.getItem(key),j=envelope(raw);
   const existing=raw?(j?(field(j.current)?j.current:null):wrap(raw,0)):null;
   if((raw&&!existing)||(existing?.revision??-1)!==revision){readOnly=true;return {ok:false,reason:'other-writer'};}
   const value=JSON.stringify({journal:VERSION,current:wrap(payload,revision+1),previous:existing});
   storage.setItem(key,value);revision++;
   return {ok:true,revision};
  }catch{return {ok:false,reason:'storage-or-schema'};}
 }
 function reset(payload){
  try{
   decode(payload);
   const raw=storage.getItem(key);
   if(raw)storage.setItem(key+'.backup',raw);
   storage.setItem(key,JSON.stringify({journal:VERSION,current:wrap(payload,0),previous:null}));
   readOnly=false;revision=0;return {ok:true,revision:0};
  }catch{return {ok:false,reason:'could-not-make-backup'};}
 }
 function schedule(payload){
  if(!locks?.request)return Promise.resolve(commit(payload));
  queued=payload;
  if(pending)return pending;
  pending=locks.request(key,()=>{const next=queued;queued=null;return commit(next);}).finally(()=>{pending=null;});
  return pending;
 }
 return {load,commit,schedule,reset,status:()=>({revision,readOnly,serialized:!!locks?.request})};
}
