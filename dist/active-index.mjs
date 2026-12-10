// Indexed max heap: O(log n) add/remove; select top k without a full scan.
export class ActiveIndex {
 #a=[];#ix=new Map();#better;
 constructor(better){this.#better=better}
 #swap(i,j){
  const a=this.#a;[a[i],a[j]]=[a[j],a[i]];this.#ix.set(a[i].id,i);this.#ix.set(a[j].id,j);
 }
 #up(i){
  while(i){const p=(i-1)>>1;if(!this.#better(this.#a[i],this.#a[p]))break;this.#swap(i,p);i=p}return i;
 }
 add(v){this.#ix.set(v.id,this.#a.length);this.#a.push(v);this.#up(this.#a.length-1)}
 remove(id){
  const i=this.#ix.get(id);if(i===undefined)return;
  const a=this.#a, x=a.pop();this.#ix.delete(id);
  if(i===a.length)return;
  a[i]=x;this.#ix.set(x.id,i);let j=this.#up(i);
  while(true){
   let b=j;
   for(const c of [j*2+1,j*2+2])if(c<a.length&&this.#better(a[c],a[b]))b=c;
   if(b===j)break;this.#swap(j,b);j=b;
  }
 }
 top(k){
  if(!this.#a.length)return [];
  const a=this.#a,frontier=[0],out=[];
  while(frontier.length&&out.length<k){
   let b=0;
   for(let j=1;j<frontier.length;j++)if(this.#better(a[frontier[j]],a[frontier[b]]))b=j;
   const [i]=frontier.splice(b,1);out.push(a[i]);
   for(const c of [i*2+1,i*2+2])if(c<a.length)frontier.push(c);
  }
  return out;
 }
}
