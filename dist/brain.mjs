// Small trainable recurrent workspace, from scratch. No model API and no teacher actions.
export const A=9,L=12,N=5,B=2,F=11;
export const zeros=n=>Array(n).fill(0);
export function rng(seed){let s=seed>>>0;return ()=>{s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296;};}
const sum=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const softmax=x=>{const max=Math.max(...x),y=x.map(v=>Math.exp(v-max)),d=y.reduce((s,v)=>s+v,0);return y.map(v=>v/d);};
export const draw=(p,roll)=>{for(let i=0;i<p.length-1;i++){roll-=p[i];if(roll<0)return i;}return p.length-1;};
export function init(random){
 const mat=(n,m)=>Array.from({length:n},()=>Array.from({length:m},()=>.34*(random()-.5)));
 return {enc:mat(N*L,F+1),query:mat(B,L+1),integrate:mat(L,3*L+1),actor:mat(A,L+1),critic:mat(1,L+1),world:mat(A*8,L+1)};
}
export function read(w,streams,previous,{withoutBroadcast=false}={}){
 const x=streams.map(a=>[...a,1]);
 const nodes=x.map((row,j)=>Array.from({length:L},(_,k)=>Math.tanh(sum(w.enc[j*L+k],row))));
 const attention=w.query.map(q=>softmax(nodes.map(n=>sum(q,[...n,1]))));
 const slots=attention.map(a=>Array.from({length:L},(_,k)=>sum(a,nodes.map(n=>n[k]))));
 const combined=[...previous,...(withoutBroadcast?zeros(2*L):slots.flat()),1];
 const h=w.integrate.map(r=>Math.tanh(sum(r,combined)));
 const y=[...h,1];
 const p=softmax(w.actor.map(r=>sum(r,y)));
 const v=sum(w.critic[0],y);
 const forecasts=Array.from({length:A},(_,a)=>{
  const out=w.world.slice(a*8,a*8+8).map(r=>sum(r,y));
  return {mean:out.slice(0,4).map(Math.tanh),logVariance:out.slice(4).map(t=>clamp(t,-2,1)),raw:out};
 });
 return {x,nodes,attention,slots,combined,h,y,p,v,forecasts};
}
export function learn(w,t,action,reward,successor,delta,lr=.018){
 const adv=clamp(reward+.91*successor-t.v,-2.5,2.5), f=t.forecasts[action];
 const dh=zeros(L), adjust=(r,inputs,g,acc=null)=>{for(let i=0;i<r.length;i++){if(acc&&i<acc.length)acc[i]+=r[i]*g;r[i]+=lr*clamp(g*inputs[i],-2,2);}};
 for(let i=0;i<A;i++)adjust(w.actor[i],t.y,adv*(Number(action===i)-t.p[i]),dh);
 adjust(w.critic[0],t.y,.46*adv,dh);
 for(let i=0;i<4;i++){
  const e=clamp(delta[i],-1,1)-f.mean[i],precision=Math.exp(-f.logVariance[i]),off=action*8;
  adjust(w.world[off+i],t.y,.09*e*precision*(1-f.mean[i]**2),dh);
  if(f.raw[4+i]>-2&&f.raw[4+i]<1)adjust(w.world[off+i+4],t.y,.045*(e*e*precision-1),dh);
 }
 const di=zeros(3*L);
 for(let j=0;j<L;j++)adjust(w.integrate[j],t.combined,dh[j]*(1-t.h[j]**2),di);
 const dn=Array.from({length:N},()=>zeros(L));
 for(let b=0;b<B;b++){
  const g=di.slice((b+1)*L,(b+2)*L),q=w.query[b],dq=zeros(L+1);
  for(let j=0;j<N;j++){
   const a=t.attention[b][j],n=t.nodes[j];
   const dlog=a*sum(g,n.map((v,k)=>v-t.slots[b][k]));
   for(let k=0;k<L;k++){dn[j][k]+=a*g[k]+dlog*q[k];dq[k]+=dlog*n[k];}
  }
  for(let k=0;k<L;k++)q[k]+=lr*clamp(dq[k],-2,2);
 }
 for(let j=0;j<N;j++)for(let k=0;k<L;k++)adjust(w.enc[j*L+k],t.x[j],dn[j][k]*(1-t.nodes[j][k]**2));
 return adv;
}
