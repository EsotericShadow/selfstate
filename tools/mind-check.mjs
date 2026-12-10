#!/usr/bin/env node
// One real reply, with background thoughts off and a one-call cap. Run on the Mac that holds the key:
//   cd /Volumes/T7/Room01-interface-pass && node tools/mind-check.mjs
// It starts the Room 01 server on a spare port, checks the caps, makes exactly one paid call (a reply),
// shows that a second call is refused, and stops the server. The key is read by the server from the
// Keychain (or OPENAI_API_KEY) and is never printed. Today's usage is added to .mind-usage.json.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=8100+Math.floor(Math.random()*800),base=`http://127.0.0.1:${port}`;
const env={...process.env,PORT:String(port),ROOM01_MAX_CALLS:'1'};
env.ROOM01_THOUGHTS='off'; // background thoughts off for this check only
const server=spawn(process.execPath,[path.join(root,'serve.mjs')],{env,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>{log+=d;});server.stderr.on('data',d=>{log+=d;});
const stop=code=>{server.kill();process.exit(code);};
const step=(ok,text)=>{console.log((ok?'  ok   ':'  FAIL ')+text);if(!ok)fail=true;};
let fail=false;
const post=(kind,body)=>fetch(`${base}/api/mind/${kind}`,{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify(body)});

for(let i=0;i<50&&!/Room 01 is at/.test(log);i++)await new Promise(r=>setTimeout(r,100));
if(!/Room 01 is at/.test(log)){console.log('The server did not start:\n'+log);stop(1);}
console.log('Server: '+log.trim().split('\n').slice(1).join(' '));
const status=async()=>(await fetch(base+'/api/mind/status')).json();
const before=await status();
if(!before.keyFrom){
 console.log('\nNo key found, so no call was made. Store it once with:\n  security add-generic-password -a "$USER" -s room01-openai -w\nthen run this again.');
 stop(1);
}
console.log(`\nKey from ${before.keyFrom}. Model ${before.replyModel}. Today so far: ${before.today.calls} calls, ${before.today.tokens} tokens.\n`);
step(before.thoughts===false,'background thoughts are off on the server');
const t=await post('think',{doing:'standing by the window'});
step(t.status===403&&(await t.json()).error==='thoughts-off','a background thought is refused before reaching OpenAI');
step((await status()).calls===0,'no model call was made for it');

const started=Date.now();
const r=await post('reply',{heard:'Hi, it’s Gabe. Can you hear me? What can you see right now?',
 doing:'standing near the table',body:[{signal:'thirst',level:'low',trend:'steady'}],
 senses:[{id:'sense-1',sense:'vision',status:'perceived',direction:'ahead',range:'nearby'},{id:'sense-2',sense:'hear',status:'perceived',direction:'ahead',range:'nearby'}],
 turns:[],memories:[]});
const j=await r.json().catch(()=>({}));
step(r.ok&&typeof j.reply==='string'&&j.reply.length>0,`one real reply came back (${Date.now()-started} ms, HTTP ${r.status})`);
if(j.reply)console.log(`\n  He said: "${j.reply}"\n  Evidence he cited: ${j.evidenceIds?.length?j.evidenceIds.join(', '):'none'}\n`);
else console.log('  Server error: '+JSON.stringify(j)+'\n  Server log: '+log.split('\n').filter(l=>l.includes('[mind]')).join(' | '));
const after=await status();
step(after.calls===1,`calls this run: ${after.calls} (cap ${after.cap})`);
console.log(`  tokens used by this call: ${after.today.tokens-before.today.tokens}; today now ${after.today.calls} calls, ${after.today.tokens} tokens`);
const again=await post('reply',{heard:'One more?'});
step(again.status===429,'a second call is refused by the cap');
step((await status()).calls===1,'and was not sent');
console.log(fail?'\nSomething above failed.':'\nAll good. Start him with: node serve.mjs');
stop(fail?1:0);
