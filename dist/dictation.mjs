export function createDictation({Recognition,activeCall,say,receive,listen,fallback,timeout=12000,schedule=setTimeout,cancel=clearTimeout}){
 let session=null;
 const valid=q=>q===session&&activeCall()===q.call;
 function stop(){
  const q=session;session=null;if(!q)return;
  cancel(q.timer);listen(false);
  try{q.recognition.abort();}catch{}
 }
 return {stop,start(){
  if(session){stop();say('Mic off.');return;}
  const call=activeCall();if(!call)return;
  if(typeof Recognition!=='function'){fallback('Browser mic isn’t available here.');return;}
  let recognition;
  try{recognition=new Recognition();}catch{fallback('Couldn’t open the browser mic.');return;}
  const q={call,recognition,timer:null};session=q;
  recognition.lang='en-US';recognition.continuous=false;recognition.interimResults=false;
  recognition.onstart=()=>{if(valid(q)){listen(true);say('Listening…');}else if(session===q)stop();};
  recognition.onresult=e=>{
   if(!valid(q))return;
   const result=e.results?.[e.resultIndex??0];
   const words=result?.[0]?.transcript?.trim();
   if(result?.isFinal===false)return;
   stop();
   if(words){say('He received your words.');receive(words);}
   else fallback('No words were recognized.');
  };
  recognition.onerror=e=>{
   if(!valid(q))return;
   stop();
   const message={'not-allowed':'Mic permission was denied.','service-not-allowed':'This browser blocked speech recognition.','audio-capture':'No microphone is available.','network':'The browser’s dictation service couldn’t connect.','no-speech':'No speech was recognized.'}[e?.error]??'The browser couldn’t transcribe your voice.';
   fallback(message);
  };
  recognition.onend=()=>{if(!valid(q))return;stop();fallback('Dictation ended without words.');};
  q.timer=schedule(()=>{if(valid(q)){stop();fallback('No transcription came back.');}},timeout);
  try{say('Starting the mic…');recognition.start();}
  catch{stop();fallback('Couldn’t start the browser mic.');}
 }};
}
