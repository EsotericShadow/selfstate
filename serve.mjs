#!/usr/bin/env node
// Room 01 local server: serves dist/ and gives the resident a mind link to OpenAI.
// The API key never reaches the page, the logs or the repository. It is read from the
// OPENAI_API_KEY environment variable or, on a Mac, from the Keychain item "room01-openai".
// The page can only send structured packets; this server writes the prompts itself.
//
//   node serve.mjs                 serve on http://127.0.0.1:8080/
//   PORT=8090 node serve.mjs       another port
// No caps by default: his thoughts run as often as he has them and your OpenAI account's billing settings
// are the only limit. Usage is still counted per day in .mind-usage.json and shown in the inspector.
// Optional limits (0 or unset = no limit):
//   ROOM01_MAX_CALLS=500 node serve.mjs        model calls for this run
//   ROOM01_DAILY_CALLS / ROOM01_DAILY_TOKENS    per day, kept across restarts
//   ROOM01_THOUGHTS=off node serve.mjs         only replies to you call the model
import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.join(here,'dist');
const PORT=Number(process.env.PORT)||8080;
const HOST='127.0.0.1';
const MODEL=process.env.ROOM01_MODEL||'gpt-6-luna';
const REPLY_MODEL=process.env.ROOM01_REPLY_MODEL||MODEL;
// 0 means no limit.
const limit=v=>{const n=Math.max(0,Number(v??0)|0);return n>0?n:Infinity;};
const MAX_CALLS=limit(process.env.ROOM01_MAX_CALLS);
const THOUGHTS=!/^(off|0|false|no)$/i.test(process.env.ROOM01_THOUGHTS??'on');
const DAILY_CALLS=limit(process.env.ROOM01_DAILY_CALLS);
const DAILY_TOKENS=limit(process.env.ROOM01_DAILY_TOKENS);
const shown=n=>n===Infinity?'no limit':String(n);
const OPENAI_URL=process.env.ROOM01_OPENAI_URL||'https://api.openai.com/v1/responses';
const MIME={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8',
 '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg',
 '.svg':'image/svg+xml','.glb':'model/gltf-binary','.wasm':'application/wasm','.txt':'text/plain; charset=utf-8','.wav':'audio/wav'};

function readKey(){
 if(process.env.OPENAI_API_KEY?.trim())return {key:process.env.OPENAI_API_KEY.trim(),from:'environment'};
 if(process.platform==='darwin'&&!process.env.ROOM01_NO_KEYCHAIN){
  try{
   const k=execFileSync('security',['find-generic-password','-s','room01-openai','-w'],{stdio:['ignore','pipe','ignore'],timeout:5000}).toString().trim();
   if(k)return {key:k,from:'Keychain'};
  }catch{}
 }
 return {key:null,from:null};
}
const {key:API_KEY,from:KEY_FROM}=readKey();
let calls=0,failures=0,lastError=null;
// Today's usage, persisted so restarting the server does not reset it. Day = the server's local date.
const USAGE_FILE=process.env.ROOM01_USAGE_FILE||path.join(here,'.mind-usage.json');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
let usage=(()=>{try{const u=JSON.parse(readFileSync(USAGE_FILE,'utf8'));if(Number.isFinite(u.calls)&&Number.isFinite(u.tokens)&&typeof u.day==='string')return u;}catch{}return {day:today(),calls:0,tokens:0};})();
function day(){if(usage.day!==today())usage={day:today(),calls:0,tokens:0};return usage;}
function saveUsage(){try{writeFileSync(USAGE_FILE+'.tmp',JSON.stringify(usage));renameSync(USAGE_FILE+'.tmp',USAGE_FILE);}catch(e){console.log('[mind] could not save usage: '+e.code);}}
const capped=()=>calls>=MAX_CALLS||day().calls>=DAILY_CALLS||day().tokens>=DAILY_TOKENS;
const busy={think:false,reply:false};

// ---------- packet validation: only short strings and small arrays of known shape ----------
const str=(v,max=160)=>typeof v==='string'?v.replace(/[\x00-\x1f\x7f<>]/g,' ').trim().slice(0,max):'';
const list=(v,max,fn)=>Array.isArray(v)?v.slice(0,max).map(fn).filter(Boolean):[];
const sense=x=>x&&typeof x==='object'?{id:str(x.id,24),sense:str(x.sense,12),status:str(x.status,12),
 detail:str([x.direction,x.range,x.region,x.intensity,x.signal,x.level,x.confidence].filter(Boolean).join(', '),120)}:null;
const drive=x=>x&&typeof x==='object'?{signal:str(x.signal,16),level:str(x.level,12),trend:str(x.trend,12)}:null;
function common(p){
 return {doing:str(p.doing,120),why:str(p.why,120),body:list(p.body,8,drive),senses:list(p.senses,8,sense),
  surroundings:str(p.surroundings,120),call:str(p.call,80)};
}
function thinkPacket(p){
 return {...common(p),train:list(p.train,16,t=>str(t,64)),previous:list(p.previous,4,t=>str(t,160)),trigger:str(p.trigger,60)};
}
function replyPacket(p){
 return {...common(p),heard:str(p.heard,240),turns:list(p.turns,8,t=>t&&{role:t.role==='caller'?'caller':'resident',text:str(t.text,240)}),
  memories:list(p.memories,6,m=>m&&{id:str(m.id,24),text:str(m.text,200)})};
}

const PERSON='He lives alone in a small one-room apartment: a bed, a table with his computer, a chair, a cabinet, a mirror, a lamp, a small washroom corner. '+
 'He only knows what reaches his senses, his body, his memory and his own intentions. Shapes he sees are unidentified unless he is acting on them. Never mention numbers, percentages, sensors, simulations, models or data.';
const THINK_INSTRUCTIONS=PERSON+' Write his next conscious thought: one short first-person line (at most 18 words), present tense, plain everyday words, no quotation marks. '+
 'Ground it in the packet, especially his train of thought (the latest fragments of what his attention just touched) and the trigger. Do not repeat or paraphrase his previous thoughts.';
const REPLY_INSTRUCTIONS=PERSON+' Someone is talking to him on a video call through his computer. Write what he says back: first person, at most two short sentences, natural speech. '+
 'Answer from what he senses and remembers; if he cannot tell, he says so. Words cannot move his body: he never claims to have done something unless "doing" says he is doing it. '+
 'evidenceIds must list the ids of the senses or memories the reply relies on (zero to three, only ids present in the packet).';
const THOUGHT_SCHEMA={type:'object',additionalProperties:false,required:['thought'],properties:{thought:{type:'string'}}};
const REPLY_SCHEMA={type:'object',additionalProperties:false,required:['reply','evidenceIds'],properties:{reply:{type:'string'},evidenceIds:{type:'array',items:{type:'string'}}}};

async function callModel({model,instructions,packet,schema,name,maxTokens,timeoutMs}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs),started=Date.now();
 try{
  const r=await fetch(OPENAI_URL,{method:'POST',signal:controller.signal,headers:{'Authorization':'Bearer '+API_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({model,instructions,input:JSON.stringify(packet),reasoning:{effort:'none'},max_output_tokens:maxTokens,store:false,
    text:{format:{type:'json_schema',name,schema,strict:true}}})});
  const ms=Date.now()-started;
  if(!r.ok){
   let code='';try{code=(await r.json())?.error?.code??'';}catch{}
   throw Object.assign(new Error('upstream '+r.status),{status:r.status,code:String(code).slice(0,40),ms});
  }
  const data=await r.json();
  // Count what OpenAI reports; if it reports nothing, assume the most this call could have used.
  const used=Number.isFinite(data.usage?.input_tokens)&&Number.isFinite(data.usage?.output_tokens)?data.usage.input_tokens+data.usage.output_tokens:Math.ceil((instructions.length+JSON.stringify(packet).length)/3)+maxTokens;
  day().tokens+=used;saveUsage();
  const text=(data.output??[]).flatMap(o=>o?.type==='message'?o.content??[]:[]).find(c=>c?.type==='output_text')?.text;
  if(typeof text!=='string')throw Object.assign(new Error('no output text'),{status:502,ms});
  console.log(`[mind] ${name} ok ${ms} ms, tokens in ${data.usage?.input_tokens??'?'} out ${data.usage?.output_tokens??'?'}, run ${calls} calls, today ${usage.calls} calls ${usage.tokens} tokens`);
  return JSON.parse(text);
 }catch(e){
  // A timed-out request may still have been processed and billed: count the most it could have used.
  if(e.name==='AbortError'){day().tokens+=Math.ceil((instructions.length+JSON.stringify(packet).length)/3)+maxTokens;saveUsage();}
  throw e;
 }finally{clearTimeout(timer);}
}

async function handleMind(kind,req,res){
 const origin=req.headers.origin;
 const allowed=[`http://${HOST}:${PORT}`,`http://localhost:${PORT}`];
 if(req.method!=='POST'||!allowed.includes(origin)||!/^application\/json\b/.test(req.headers['content-type']??''))return send(res,403,{error:'forbidden'});
 if(!API_KEY)return send(res,503,{error:'no-key'});
 if(kind==='think'&&!THOUGHTS)return send(res,403,{error:'thoughts-off'});
 let raw='';
 for await(const chunk of req){raw+=chunk;if(raw.length>16384)return send(res,413,{error:'too-large'});}
 let p;try{p=JSON.parse(raw);}catch{return send(res,400,{error:'bad-json'});}
 // Check and count in the same synchronous step, so simultaneous requests cannot both slip under a cap.
 if(calls>=MAX_CALLS)return send(res,429,{error:'cap-reached'});
 if(day().calls>=DAILY_CALLS||day().tokens>=DAILY_TOKENS)return send(res,429,{error:'daily-cap'});
 if(busy[kind])return send(res,429,{error:'busy'});
 busy[kind]=true;calls++;day().calls++;saveUsage();
 try{
  if(kind==='think'){
   const out=await callModel({model:MODEL,instructions:THINK_INSTRUCTIONS,packet:thinkPacket(p),schema:THOUGHT_SCHEMA,name:'thought',maxTokens:80,timeoutMs:9000});
   const thought=str(out?.thought,200);
   if(!thought||/https?:|\d{2,}%/.test(thought))return send(res,502,{error:'unusable'});
   return send(res,200,{thought,model:MODEL});
  }
  const packet=replyPacket(p);
  const out=await callModel({model:REPLY_MODEL,instructions:REPLY_INSTRUCTIONS,packet,schema:REPLY_SCHEMA,name:'reply',maxTokens:160,timeoutMs:9000});
  const reply=str(out?.reply,300), known=new Set([...packet.senses.map(x=>x.id),...packet.memories.map(x=>x.id)]);
  const ids=Array.isArray(out?.evidenceIds)?out.evidenceIds.filter(id=>known.has(id)).slice(0,3):[];
  if(!reply||/https?:|data:|javascript:/i.test(reply))return send(res,502,{error:'unusable'});
  return send(res,200,{reply,evidenceIds:ids,model:REPLY_MODEL});
 }catch(e){
  failures++;lastError=e.name==='AbortError'?'timeout':(e.code||e.message||'error');
  console.log(`[mind] ${kind} failed: ${lastError}`);
  return send(res,e.status===401?502:504,{error:lastError==='timeout'?'timeout':'upstream'});
 }finally{busy[kind]=false;}
}

function send(res,status,body){
 if(res.headersSent)return;
 res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
 res.end(JSON.stringify(body));
}

async function serveFile(req,res){
 let rel;
 try{rel=decodeURIComponent(new URL(req.url,'http://x').pathname);}catch{res.writeHead(400);return res.end();}
 if(rel.endsWith('/'))rel+='index.html';
 const file=path.normalize(path.join(root,rel));
 if(!file.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
 try{
  const info=await stat(file);if(!info.isFile())throw 0;
  res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]??'application/octet-stream','Cache-Control':'no-cache'});
  res.end(await readFile(file));
 }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
}

const server=http.createServer((req,res)=>{
 const url=req.url??'/';
 if(url==='/api/mind/status')return send(res,200,{ready:!!API_KEY&&!capped(),thoughts:THOUGHTS,keyFrom:KEY_FROM,model:MODEL,replyModel:REPLY_MODEL,calls,cap:MAX_CALLS===Infinity?null:MAX_CALLS,
  today:{day:day().day,calls:usage.calls,tokens:usage.tokens,callCap:DAILY_CALLS===Infinity?null:DAILY_CALLS,tokenCap:DAILY_TOKENS===Infinity?null:DAILY_TOKENS},failures,lastError});
 if(url==='/api/mind/think')return void handleMind('think',req,res);
 if(url==='/api/mind/reply')return void handleMind('reply',req,res);
 if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
 return void serveFile(req,res);
});
server.listen(PORT,HOST,()=>{
 console.log(`Room 01 is at http://${HOST}:${PORT}/`);
 console.log(API_KEY?`Mind link ready: ${MODEL}, key from ${KEY_FROM}. ${[MAX_CALLS,DAILY_CALLS,DAILY_TOKENS].every(n=>n===Infinity)?'No call or token limits; your OpenAI account settings apply.':`Limits: ${shown(MAX_CALLS)} calls per run, ${shown(DAILY_CALLS)} calls and ${shown(DAILY_TOKENS)} tokens per day.`} Used today: ${day().calls} calls, ${usage.tokens} tokens. Background thoughts ${THOUGHTS?'on':'off'}.`
  :'No OpenAI key found. The room runs, but foreground thoughts and model replies stay off. See MIND.md.');
});
