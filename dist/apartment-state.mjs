const unit=x=>Math.max(0,Math.min(1,x));
const defaults=()=>({bladder:.25,stress:.2,boredom:.36,quiet:0,lastUse:-1,sketches:0,readings:0});
export function apartment(s){
 const a=s.apartment??=defaults();
 for(const [k,f] of Object.entries(defaults()))if(!Number.isFinite(a[k]))a[k]=f;
 for(const k of ['bladder','stress','boredom'])a[k]=unit(a[k]);
 return a;
}
export function updateApartment(s){
 const a=apartment(s),b=s.body;
 a.bladder=unit(a.bladder+.000108);
 const pressure=Math.max(0,b.thirst-.60,b.hunger-.63,b.fatigue-.64,a.bladder-.60);
 const resting=b.pose==='sleep'||b.pose==='sit';
 a.stress=unit(a.stress+.00080*pressure-(b.pose==='sleep'?.0022:resting&&pressure<.18?.00095:pressure<.10?.00029:0));
 // Quiet can be restorative; understimulation rises gradually, not with every idle frame.
 const engaged=['read','sketch','roll'].includes(s.action.kind)&&s.action.phase==='interact';
 a.quiet=(s.action.kind==='idle'||b.pose==='sit')?a.quiet+1:0;
 if(engaged)a.boredom=unit(a.boredom-.00085);
 else if(b.pose!=='sleep'&&a.quiet>600)a.boredom=unit(a.boredom+.00024);
 return a;
}
export function drank(s){
 const a=apartment(s);a.bladder=unit(a.bladder+.235);
}
export function relieved(s){
 const a=apartment(s),change=Math.max(0,a.bladder-.09);
 a.bladder-=change;a.lastUse=s.step;
 return change;
}
export function finishedActivity(s,kind){
 const a=apartment(s);
 const k=kind==='sketch'?'sketches':'readings';
 a[k]=Math.min(12,a[k]+1);
 const novelty=.32/Math.sqrt(a[k]);
 a.boredom=unit(a.boredom-novelty);
 a.stress=unit(a.stress-.095);
 return novelty;
}
