// Browser-only, opt-in audition of the two ear signals.
export function createRoomMonitor(Context,onChange=()=>{}){
 let context=null, gain=null, enabled=false, serial=0;
 const active=new Set();
 const mute=()=>{
  ++serial;enabled=false;
  for(const node of active)try{node.stop();}catch{}
  if(gain)gain.gain.value=0;
  onChange(false);
 };
 async function enable(){
  if(!Context||enabled)return enabled;
  const request=++serial;
  try{
   if(!context){context=new Context();gain=context.createGain();gain.gain.value=0;gain.connect(context.destination);}
   await context.resume();
   if(request!==serial||context.state!=='running')return false;
   gain.gain.value=.60;enabled=true;onChange(true);return true;
  }catch{return false;}
 }
 function play(wave){
  if(!enabled||context?.state!=='running'||active.size>=4)return;
  const b=context.createBuffer(2,wave.left.length,wave.sampleRate);
  b.copyToChannel(wave.left,0);b.copyToChannel(wave.right,1);
  const node=context.createBufferSource();node.buffer=b;node.connect(gain);
  node.onended=()=>{active.delete(node);node.disconnect();};
  node.start();active.add(node);
 }
 return Object.freeze({enable,mute,play,get enabled(){return enabled;}});
}
