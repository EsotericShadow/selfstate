// Classical simulation of a two-qubit pure state. Qubit 0 is the low-order bit.
// Each amplitude is [real, imaginary]. Gates mutate only this 4-amplitude register.
const S=Math.SQRT1_2;
const finiteTheta=t=>{if(!Number.isFinite(t)) throw TypeError('Invalid angle');return t};
const bit=q=>{if(q!==0&&q!==1)throw RangeError('Expected qubit 0 or 1');return 1<<q};
const freeze=xs=>Object.freeze(xs);
export class QuantumPair{
 #v=new Float64Array([1,0,0,0,0,0,0,0]);
 #pair(q,aa,ab,ba,bb){
  const mask=bit(q),v=this.#v;
  for(let i=0;i<4;i++) if(!(i&mask)){
   const a=2*i,b=2*(i|mask);
   for(let k=0;k<2;k++){
    const x=v[a+k],y=v[b+k];v[a+k]=aa*x+ab*y;v[b+k]=ba*x+bb*y;
   }
  }
  return this;
 }
 h(q){return this.#pair(q,S,S,S,-S);}
 ry(q,t){const c=Math.cos(finiteTheta(t)/2),s=Math.sin(t/2);return this.#pair(q,c,-s,s,c);}
 phase(q,t){
  const m=bit(q),c=Math.cos(finiteTheta(t)),s=Math.sin(t),v=this.#v;
  for(let i=0;i<4;i++)if(i&m){const a=v[2*i],b=v[2*i+1];v[2*i]=c*a-s*b;v[2*i+1]=s*a+c*b;}
  return this;
 }
 cnot(source,target){
  const c=bit(source),t=bit(target);
  if(c===t)throw RangeError('Control must differ from target');
  const v=this.#v;
  for(let i=0;i<4;i++)if((i&c)&&!(i&t)){
   const a=2*i,b=2*(i|t);for(let k=0;k<2;k++)[v[a+k],v[b+k]]=[v[b+k],v[a+k]];
  }
  return this;
 }
 probabilities(){return freeze(Array.from({length:4},(_,i)=>this.#v[2*i]**2+this.#v[2*i+1]**2));}
 concurrence(){
  const [ar,ai,br,bi,cr,ci,dr,di]=this.#v;
  return Math.min(1,2*Math.hypot(ar*dr-ai*di-br*cr+bi*ci,ar*di+ai*dr-br*ci-bi*cr));
 }
 sample(u){
  if(!Number.isFinite(u)||u<0||u>=1)throw RangeError('Sample must lie in [0,1)');
  const p=this.probabilities(),total=p.reduce((a,b)=>a+b,0);let acc=0;
  for(let i=0;i<4;i++){acc+=p[i];if(u*total<acc)return i;}
  return 3;
 }
}
export function coupledForecast(prior,{coupled=true,relativePhase=0}={}){
 if(!Number.isFinite(prior)||prior<0||prior>1)throw RangeError('Expected probability in [0,1]');
 const theta=2*Math.asin(Math.sqrt(prior));
 const pair=new QuantumPair().ry(0,theta).phase(0,relativePhase);
 if(coupled)pair.cnot(0,1);else pair.ry(1,theta);
 const p=pair.probabilities();
 return freeze({states:freeze(['no-contact/no-overload','contact/no-overload','no-contact/overload','contact/overload']),
   probabilities:p,concurrence:pair.concurrence(),jointEntropy:p.reduce((s,x)=>x>0?s-x*Math.log2(x):s,0)});
}
