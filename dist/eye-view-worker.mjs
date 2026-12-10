import {EyeViewRenderer} from './binocular-retina.mjs';

const renderer=new EyeViewRenderer();
export function renderEyeReview({world,fixation,quality,serial}){
 const origin=renderer.capture(world,{fixation,mode:quality}),transfer=[];
 const copy=p=>{
  const rgba=p.rgba.slice(),depthCm=p.depthCm.slice();
  transfer.push(rgba.buffer,depthCm.buffer);
  return {rgba,depthCm};
 };
 const section=data=>({...data,left:copy(data.left),right:copy(data.right)});
 const view={...origin,overview:section(origin.overview),fovea:section(origin.fovea)};
 return {response:{serial,view},transfer};
}

if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)self.addEventListener('message',e=>{
 try{const {response,transfer}=renderEyeReview(e.data);self.postMessage(response,transfer);}
 catch{self.postMessage({serial:e.data?.serial,error:true});}
});
