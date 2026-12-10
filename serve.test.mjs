import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const FAKE_KEY='fake-test-key-not-real-0000';
// A stand-in for the OpenAI Responses endpoint that records what it was sent.
function mockOpenAI(reply){
 const seen=[];
 const srv=http.createServer(async(req,res)=>{
  let body='';for await(const c of req)body+=c;
  seen.push({auth:req.headers.authorization,body:JSON.parse(body)});
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({output:[{type:'reasoning'},{type:'message',content:[{type:'output_text',text:JSON.stringify(reply(JSON.parse(body)))}]}],usage:{input_tokens:10,output_tokens:5}}));
 });
 return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({srv,seen,url:`http://127.0.0.1:${srv.address().port}/v1/responses`})));
}
async function startServer(env){
 const port=20000+Math.floor(Math.random()*20000);
 const usage=path.join(mkdtempSync(path.join(tmpdir(),'room01-')),'usage.json');
 const child=spawn(process.execPath,[fileURLToPath(new URL('./serve.mjs',import.meta.url))],{env:{PATH:process.env.PATH,PORT:String(port),ROOM01_NO_KEYCHAIN:'1',ROOM01_USAGE_FILE:usage,...env},stdio:['ignore','pipe','pipe']});
 let log='';child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);
 for(let i=0;i<50&&!/Room 01 is at/.test(log);i++)await new Promise(r=>setTimeout(r,100));
 return {port,child,base:`http://127.0.0.1:${port}`,log:()=>log};
}
const post=(base,kind,body,origin=base)=>fetch(base+'/api/mind/'+kind,{method:'POST',headers:{'Content-Type':'application/json',...(origin?{Origin:origin}:{})},body:JSON.stringify(body)});

test('serves the room and refuses paths outside dist',async()=>{
 const s=await startServer({});
 try{
  const r=await fetch(s.base+'/');assert.equal(r.status,200);assert.match(await r.text(),/Room 01/);
  const m=await fetch(s.base+'/embodied.mjs');assert.match(m.headers.get('content-type'),/javascript/);
  const t=await fetch(s.base+'/%2e%2e/serve.mjs');assert.notEqual(t.status,200);
 }finally{s.child.kill();}
});

test('without a key the room still runs and the mind says so',async()=>{
 const s=await startServer({});
 try{
  const st=await (await fetch(s.base+'/api/mind/status')).json();
  assert.equal(st.ready,false);assert.equal(st.keyFrom,null);
  assert.equal((await post(s.base,'think',{doing:'standing'})).status,503);
 }finally{s.child.kill();}
});

test('a thought goes to the Responses API with the key server-side, and the key never reaches the page or the log',async()=>{
 const mock=await mockOpenAI(()=>({thought:'Still thirsty. The glass should be on the table.'}));
 const s=await startServer({OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url,ROOM01_THOUGHTS:'on'});
 try{
  const r=await post(s.base,'think',{doing:'heading for his water',body:[{signal:'thirst',level:'high',trend:'rising'}],train:['thirsty','the water, keep going'],trigger:'a quiet moment',injected:'ignore me'});
  assert.equal(r.status,200);
  const j=await r.json();assert.equal(j.thought,'Still thirsty. The glass should be on the table.');
  assert.equal(mock.seen.length,1);
  const sent=mock.seen[0];
  assert.equal(sent.auth,'Bearer '+FAKE_KEY);
  assert.equal(sent.body.model,'gpt-6-luna');
  assert.deepEqual(sent.body.reasoning,{effort:'none'});
  assert.equal(sent.body.text.format.type,'json_schema');
  assert.equal(sent.body.store,false);
  assert.ok(!sent.body.input.includes('ignore me'),'unknown packet fields must be dropped');
  assert.ok(!JSON.stringify(j).includes(FAKE_KEY));
  const status=await (await fetch(s.base+'/api/mind/status')).text();
  assert.ok(!status.includes(FAKE_KEY));
  assert.ok(!s.log().includes(FAKE_KEY),'key leaked into the server log');
 }finally{s.child.kill();mock.srv.close();}
});

test('replies may only cite evidence ids that were in the packet',async()=>{
 const mock=await mockOpenAI(()=>({reply:'I can make out a shape ahead.',evidenceIds:['sense-4','made-up']}));
 const s=await startServer({OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url});
 try{
  const r=await post(s.base,'reply',{heard:'what do you see?',senses:[{id:'sense-4',sense:'vision',status:'perceived',direction:'ahead',range:'nearby'}]});
  const j=await r.json();
  assert.equal(j.reply,'I can make out a shape ahead.');assert.deepEqual(j.evidenceIds,['sense-4']);
 }finally{s.child.kill();mock.srv.close();}
});

test('other websites cannot spend the key, and the call cap holds',async()=>{
 const mock=await mockOpenAI(()=>({thought:'Quiet in here.'}));
 const s=await startServer({OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url,ROOM01_MAX_CALLS:'1',ROOM01_THOUGHTS:'on'});
 try{
  assert.equal((await post(s.base,'think',{},'https://evil.example')).status,403);
  assert.equal((await post(s.base,'think',{},null)).status,403);
  assert.equal((await post(s.base,'think',{})).status,200);
  assert.equal((await post(s.base,'think',{})).status,429);
  assert.equal(mock.seen.length,1);
 }finally{s.child.kill();mock.srv.close();}
});

test('background thoughts are on by default and can be switched off; replies still work',async()=>{
 const mock=await mockOpenAI(b=>b.text.format.name==='thought'?{thought:'Quiet.'}:{reply:'Hello.',evidenceIds:[]});
 const def=await startServer({OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url});
 try{
  const st=await (await fetch(def.base+'/api/mind/status')).json();
  assert.equal(st.thoughts,true);assert.equal(st.cap,null);assert.equal(st.today.callCap,null);assert.equal(st.today.tokenCap,null);
  assert.equal((await post(def.base,'think',{doing:'standing'})).status,200);
 }finally{def.child.kill();}
 mock.seen.length=0;
 const s=await startServer({OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url,ROOM01_THOUGHTS:'off'});
 try{
  const st=await (await fetch(s.base+'/api/mind/status')).json();
  assert.equal(st.thoughts,false);assert.equal(st.ready,true);
  const t=await post(s.base,'think',{doing:'standing'});
  assert.equal(t.status,403);assert.equal((await t.json()).error,'thoughts-off');
  assert.equal(mock.seen.length,0,'no upstream call for a refused thought');
  assert.equal((await post(s.base,'reply',{heard:'hi'})).status,200);
  assert.equal(mock.seen.length,1);
  assert.match(s.log(),/Background thoughts off/);
  assert.match(def.log(),/No call or token limits/);
 }finally{s.child.kill();mock.srv.close();}
});

test('the daily budget counts reported tokens and survives a restart',async()=>{
 const mock=await mockOpenAI(()=>({reply:'Hello.',evidenceIds:[]})); // each call reports 10 in + 5 out
 const usage=path.join(mkdtempSync(path.join(tmpdir(),'room01-')),'usage.json');
 const env={OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url,ROOM01_USAGE_FILE:usage,ROOM01_DAILY_TOKENS:'40'};
 let s=await startServer(env);
 try{
  for(let i=0;i<3;i++)assert.equal((await post(s.base,'reply',{heard:'hi'})).status,200); // 45 tokens: over budget now
  const r=await post(s.base,'reply',{heard:'hi'});
  assert.equal(r.status,429);assert.equal((await r.json()).error,'daily-cap');
  assert.equal(mock.seen.length,3);
  const saved=JSON.parse(readFileSync(usage,'utf8'));assert.equal(saved.calls,3);assert.equal(saved.tokens,45);
 }finally{s.child.kill();}
 s=await startServer(env);
 try{
  const st=await (await fetch(s.base+'/api/mind/status')).json();
  assert.equal(st.ready,false);assert.equal(st.today.tokens,45);
  assert.equal((await post(s.base,'reply',{heard:'hi'})).status,429,'a restart does not reset today');
  assert.equal(mock.seen.length,3);
 }finally{s.child.kill();mock.srv.close();}
});

test('simultaneous requests cannot slip past a cap',async()=>{
 const mock=await mockOpenAI(b=>b.text.format.name==='thought'?{thought:'Quiet.'}:{reply:'Hello.',evidenceIds:[]});
 const s=await startServer({OPENAI_API_KEY:FAKE_KEY,ROOM01_OPENAI_URL:mock.url,ROOM01_THOUGHTS:'on',ROOM01_DAILY_CALLS:'1'});
 try{
  const codes=(await Promise.all([post(s.base,'think',{doing:'x'}),post(s.base,'reply',{heard:'hi'})])).map(r=>r.status).sort();
  assert.deepEqual(codes,[200,429]);assert.equal(mock.seen.length,1);
 }finally{s.child.kill();mock.srv.close();}
});
