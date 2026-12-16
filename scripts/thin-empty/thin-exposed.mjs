import { readFileSync, writeFileSync } from 'node:fs';
const ROOT='/Users/gabrielchang/Suzhou-GTA', S=ROOT+'/data/cache/thin-empty/';
const m=JSON.parse(readFileSync(process.env.MAP ?? ROOT+'/public/data/suzhou-mini.json','utf8'));
const flagged=JSON.parse(readFileSync(S+'thin.json','utf8'));
const inPoly=(x,y,p)=>{let c=false;for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){const xi=p[i],yi=p[i+1],xj=p[j],yj=p[j+1];if((yi>y)!==(yj>y)&&x<((xj-xi)*(y-yi))/(yj-yi)+xi)c=!c;}return c;};
const all=m.buildings.map((b,i)=>({p:b.p,h:b.h,i,src:'osm'}));
const f=m.infill;for(let i=0;i+6<f.length;i+=7){const[cx,cy,a,hl,hw,h]=f.slice(i,i+7);const c=Math.cos(a),s=Math.sin(a);const p=[];for(const[u,v]of[[-hl,-hw],[hl,-hw],[hl,hw],[-hl,hw]])p.push(cx+u*c-v*s,cy+u*s+v*c);all.push({p,h,i:i/7,src:'infill'});}
const G=10,grid=new Map();for(const b of all){let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;for(let k=0;k<b.p.length;k+=2){x0=Math.min(x0,b.p[k]);x1=Math.max(x1,b.p[k]);y0=Math.min(y0,b.p[k+1]);y1=Math.max(y1,b.p[k+1]);}for(let i=Math.floor(x0/G);i<=Math.floor(x1/G);i++)for(let j=Math.floor(y0/G);j<=Math.floor(y1/G);j++){const k=i+','+j;(grid.get(k)??grid.set(k,[]).get(k)).push(b);}}
const at=(x,y,self)=>{let best=null;for(const b of grid.get(Math.floor(x/G)+','+Math.floor(y/G))??[]){if(b===self)continue;if(inPoly(x,y,b.p)&&(!best||b.h>best.h))best=b;}return best;};
const res=[];
for(const o of flagged){const self=all.find(b=>b.src===o.src&&b.i===o.i);const p=self.p,n=p.length/2;
 // signed area for orientation
 let A=0;for(let i=0;i<n;i++){const j=(i+1)%n;A+=p[2*i]*p[2*j+1]-p[2*j]*p[2*i+1];}const sg=A>0?1:-1;
 let tot=0,cov=0,covH=0;
 for(let i=0;i<n;i++){const j=(i+1)%n;const dx=p[2*j]-p[2*i],dy=p[2*j+1]-p[2*i+1],L=Math.hypot(dx,dy);if(L<0.2)continue;const nx=sg*dy/L,ny=-sg*dx/L;
  for(let t=0.25;t<L;t+=0.5){const x=p[2*i]+dx*t/L+nx*0.6,y=p[2*i+1]+dy*t/L+ny*0.6;tot++;const b=at(x,y,self);if(b){cov++;if(b.h>=o.h-1.5)covH++;}}}
 o.adj=+(cov/tot).toFixed(2);o.adjH=+(covH/tot).toFixed(2);
 // exposed: visible as its own odd shape
 o.exposed = o.adjH<0.35;
 res.push(o);}
writeFileSync(S+'thin2.json',JSON.stringify(res));
const lm=new Set([7,8,9,5,3,4,2]);
const pick=res.filter(o=>!(o.name&&lm.has(o.s)));
const exp=pick.filter(o=>o.exposed);
const c=(a,f)=>a.filter(f).length;
console.log('flagged',res.length,'non-landmark',pick.length,'exposed',exp.length,'thin-exposed',c(exp,o=>o.thin),'slender-exposed',c(exp,o=>o.slender));
console.log('exposed thin w<1.5',c(exp,o=>o.thin&&o.w<1.5),'w1.5-3',c(exp,o=>o.thin&&o.w>=1.5));
console.log('exposed slender h>=20',c(exp,o=>o.slender&&o.h>=20));
console.log('with table row',c(exp,o=>o.flags.includes('tr')),'infill',c(exp,o=>o.src==='infill'));
for(const o of exp.sort((a,b)=>b.h/b.w-a.h/a.w).slice(0,30))console.log(o.src,o.i,o.name||'','s'+o.s,'h',o.h,'w',o.w,'l',o.l,'@',o.x,o.y,'adj',o.adj,o.adjH,o.thin?'纸':'',o.slender?'细高':'');
