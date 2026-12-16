import { readFileSync, writeFileSync } from 'node:fs';
const ROOT='/Users/gabrielchang/Suzhou-GTA';
const m=JSON.parse(readFileSync(process.env.MAP ?? ROOT+'/public/data/suzhou-mini.json','utf8'));
const inPoly=(x,y,p)=>{let c=false;for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){const xi=p[i],yi=p[i+1],xj=p[j],yj=p[j+1];if((yi>y)!==(yj>y)&&x<((xj-xi)*(y-yi))/(yj-yi)+xi)c=!c;}return c;};
const B=m.boundary;
const all=m.buildings.map((b,i)=>({...b,src:'osm',i}));
const f=m.infill;for(let i=0;i+6<f.length;i+=7){const[cx,cy,a,hl,hw,h,fr]=f.slice(i,i+7);const c=Math.cos(a),s=Math.sin(a);const p=[];for(const[u,v]of[[-hl,-hw],[hl,-hw],[hl,hw],[-hl,hw]])p.push(cx+u*c-v*s,cy+u*s+v*c);all.push({p,h,s:1,src:'infill',i:i/7,fr});}
function metrics(p){const n=p.length/2;let A=0,P=0;for(let i=0;i<n;i++){const j=(i+1)%n;A+=p[2*i]*p[2*j+1]-p[2*j]*p[2*i+1];P+=Math.hypot(p[2*j]-p[2*i],p[2*j+1]-p[2*i+1]);}A=Math.abs(A)/2;
 let best=null;for(let i=0;i<n;i++){const j=(i+1)%n;let dx=p[2*j]-p[2*i],dy=p[2*j+1]-p[2*i+1];const L=Math.hypot(dx,dy);if(L<0.3)continue;dx/=L;dy/=L;let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9;for(let k=0;k<n;k++){const u=p[2*k]*dx+p[2*k+1]*dy,v=-p[2*k]*dy+p[2*k+1]*dx;a0=Math.min(a0,u);a1=Math.max(a1,u);b0=Math.min(b0,v);b1=Math.max(b1,v);}const w=Math.min(a1-a0,b1-b0),l=Math.max(a1-a0,b1-b0);if(!best||w*l<best.w*best.l)best={w,l};}
 let cx=0,cy=0;for(let i=0;i<n;i++){cx+=p[2*i];cy+=p[2*i+1];}return{A,P,w:best?best.w:0,l:best?best.l:0,t:2*A/P,cx:cx/n,cy:cy/n};}
const out=[];
for(const b of all){const g=metrics(b.p);if(!inPoly(g.cx,g.cy,B))continue;
 const nm=b.n!=null?m.names[b.n]:'';
 const thin= g.w<3 || g.t<1.3;        // paper
 const slender= b.h>=9 && (b.h/Math.max(g.w,0.1)>=3 || (b.h>=15&&g.A<60));
 if(thin||slender) out.push({src:b.src,i:b.i,name:nm,s:b.s,h:+b.h.toFixed(1),w:+g.w.toFixed(1),l:+g.l.toFixed(1),A:Math.round(g.A),t:+g.t.toFixed(2),x:+g.cx.toFixed(1),y:+g.cy.toFixed(1),thin,slender,tr:b.tr,flags:Object.keys(b).filter(k=>!['p','h','s','n','g','fr','src','i','pg'].includes(k)).join(',')});}
writeFileSync(ROOT+'/data/cache/thin-empty/thin.json',JSON.stringify(out,null,0));
const c=(f)=>out.filter(f).length;
console.log('total in town',all.length,'flagged',out.length,'thin',c(o=>o.thin),'slender',c(o=>o.slender),'both',c(o=>o.thin&&o.slender));
console.log('by src',c(o=>o.src==='osm'),c(o=>o.src==='infill'));
console.log('styles',JSON.stringify(out.reduce((a,o)=>(a[o.src+o.s]=(a[o.src+o.s]||0)+1,a),{})));
const show=(arr)=>arr.slice(0,40).forEach(o=>console.log(o.src,o.i,o.name,'s'+o.s,'h',o.h,'w',o.w,'l',o.l,'A',o.A,'t',o.t,'@',o.x,o.y,o.thin?'纸':'',o.slender?'细高':'',o.flags));
console.log('--- slender sorted by h/w');show(out.filter(o=>o.slender).sort((a,b)=>b.h/b.w-a.h/a.w));
console.log('--- thin (h>=4) sorted by w');show(out.filter(o=>o.thin&&o.h>=4).sort((a,b)=>a.w-b.w));
