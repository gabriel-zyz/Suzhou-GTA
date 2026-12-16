import { readFileSync, writeFileSync } from 'node:fs';
const ROOT='/Users/gabrielchang/Suzhou-GTA', S=ROOT+'/data/cache/thin-empty/';
const m=JSON.parse(readFileSync(process.env.MAP ?? ROOT+'/public/data/suzhou-mini.json','utf8'));
const X0=-1170,Y0=-1420,W=2340,H=2670; // 1 m cells
const N=W*H, cls=new Uint8Array(N); // 0 outside,1 bare,2 lawn,3 park,4 plaza,5 water,6 road,7 walk,8 building
const fillPoly=(p,v,only)=>{let y0=1e9,y1=-1e9;for(let i=1;i<p.length;i+=2){y0=Math.min(y0,p[i]);y1=Math.max(y1,p[i]);}
 for(let yi=Math.max(0,Math.floor(y0-Y0));yi<=Math.min(H-1,Math.ceil(y1-Y0));yi++){const y=Y0+yi+0.5;const xs=[];for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){const yi_=p[i+1],yj=p[j+1];if((yi_>y)!==(yj>y))xs.push(p[i]+(y-yi_)*(p[j]-p[i])/(yj-yi_));}xs.sort((a,b)=>a-b);
  for(let k=0;k+1<xs.length;k+=2){for(let xi=Math.max(0,Math.ceil(xs[k]-X0-0.5));xi<=Math.min(W-1,Math.floor(xs[k+1]-X0-0.5));xi++){const c=yi*W+xi;if(only?only(cls[c]):true)cls[c]=v;}}}};
// boundary
fillPoly(m.boundary,1);
const inside=(c)=>c!==0;
const up=(v)=>(c)=>c!==0&&c<v; // overwrite only lower-priority
for(const g of m.green) fillPoly(g.p, g.n!=null?3:2, up(4));
for(const g of (m.gardenWalls??[])) if(Math.hypot(g[0]-g[g.length-2],g[1]-g[g.length-1])<3) fillPoly(g,3,up(4));
for(const g of m.plazas) fillPoly(g.p,4,up(5));
for(const w of m.water.polys) fillPoly(w.p,5,inside);
// roads
const walk=(r)=>(r.s===0?3.4:r.s===1?2.6:r.s===2&&r.w>=5.5?1.2:0);
const stamp=(ax,ay,bx,by,R,v)=>{const x0=Math.floor(Math.min(ax,bx)-R-X0),x1=Math.ceil(Math.max(ax,bx)+R-X0),y0=Math.floor(Math.min(ay,by)-R-Y0),y1=Math.ceil(Math.max(ay,by)+R-Y0);const dx=bx-ax,dy=by-ay,l2=dx*dx+dy*dy||1;
 for(let yi=Math.max(0,y0);yi<=Math.min(H-1,y1);yi++)for(let xi=Math.max(0,x0);xi<=Math.min(W-1,x1);xi++){const x=X0+xi+0.5,y=Y0+yi+0.5;const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l2));if(Math.hypot(ax+dx*t-x,ay+dy*t-y)<=R){const c=yi*W+xi;if(cls[c]!==0&&cls[c]<v)cls[c]=v;}}};
for(const r of m.roads){if(r.u)continue;const wk=walk(r);for(let k=0;k+3<r.p.length;k+=2){stamp(r.p[k],r.p[k+1],r.p[k+2],r.p[k+3],r.w/2+wk,7);stamp(r.p[k],r.p[k+1],r.p[k+2],r.p[k+3],r.w/2,6);}}

// lane aprons (lanes paved to the walls)
{const la=m.laneAprons??[];let i=0;while(i<la.length){const r=m.roads[la[i]],side=la[i+1],n=la[i+2];const pts=[];for(let k=0;k<n;k++)pts.push([la[i+3+2*k],la[i+4+2*k]]);i+=3+2*n;
 const cum=[0];for(let k=0;k+3<r.p.length;k+=2)cum.push(cum[cum.length-1]+Math.hypot(r.p[k+2]-r.p[k],r.p[k+3]-r.p[k+1]));
 const at=(sv,off)=>{let k=0;while(k<cum.length-2&&cum[k+1]<sv)k++;const ax=r.p[2*k],ay=r.p[2*k+1],dx=r.p[2*k+2]-ax,dy=r.p[2*k+3]-ay,L=Math.hypot(dx,dy)||1,t=(sv-cum[k])/L;return[ax+dx*t+(-dy/L)*side*off,ay+dy*t+(dx/L)*side*off];};
 for(let k=0;k+1<pts.length;k++){const a=pts[k],b=pts[k+1];const q=[...at(a[0],r.w/2-0.2),...at(b[0],r.w/2-0.2),...at(b[0],b[1]+0.3),...at(a[0],a[1]+0.3)];fillPoly(q,7,(c)=>c!==0&&c<7);}}}
// buildings + infill
for(const b of m.buildings) fillPoly(b.p,8,inside);
const f=m.infill;for(let i=0;i+6<f.length;i+=7){const[cx,cy,a,hl,hw]=f.slice(i,i+5);const c=Math.cos(a),s=Math.sin(a);const p=[];for(const[u,v]of[[-hl,-hw],[hl,-hw],[hl,hw],[-hl,hw]])p.push(cx+u*c-v*s,cy+u*s+v*c);fillPoly(p,8,inside);}
const th=m.templeHalls??[];for(let i=0;i+5<th.length;i+=6){const[cx,cy,a,hl,hw]=th.slice(i,i+5);const c=Math.cos(a),s=Math.sin(a);const p=[];for(const[u,v]of[[-hl,-hw],[hl,-hw],[hl,hw],[-hl,hw]])p.push(cx+u*c-v*s,cy+u*s+v*c);fillPoly(p,8,inside);}
// building sites (hoarded): mark 8 m behind the hoarding as 'site' (treat as built)
const st=m.sites??[];for(let i=0;i+6<st.length;i+=7){const[ax,ay,bx,by]=st.slice(i,i+4);const dx=bx-ax,dy=by-ay,L=Math.hypot(dx,dy)||1,nx=dy/L,ny=-dx/L;fillPoly([ax,ay,bx,by,bx+nx*30,by+ny*30,ax+nx*30,ay+ny*30],8,(c)=>c===1||c===2);}
writeFileSync(S+'cls.bin',cls);
{const D=new Uint8Array(N).fill(255);const q2=new Int32Array(N);let h=0,t=0;for(let i=0;i<N;i++)if(cls[i]!==1&&cls[i]!==2){D[i]=0;q2[t++]=i;}
 while(h<t){const c=q2[h++];for(const d of[1,-1,W,-W,W+1,W-1,-W+1,-W-1]){const n=c+d;if(n<0||n>=N)continue;if(D[n]===255){D[n]=Math.min(254,D[c]+1);q2[t++]=n;}}}
 // keep cells within 4 of a core cell (D>=4)
 const K=new Uint8Array(N);h=0;t=0;const E=new Uint8Array(N).fill(255);for(let i=0;i<N;i++)if(D[i]>=4&&D[i]<255){E[i]=0;q2[t++]=i;}
 while(h<t){const c=q2[h++];if(E[c]>=4)continue;for(const d of[1,-1,W,-W,W+1,W-1,-W+1,-W-1]){const n=c+d;if(n<0||n>=N)continue;if(E[n]===255&&(cls[n]===1||cls[n]===2)){E[n]=E[c]+1;q2[t++]=n;}}}
 let removed=0;for(let i=0;i<N;i++)if((cls[i]===1||cls[i]===2)&&E[i]===255){cls[i]=9;removed++;}console.log('narrow gaps (<8 m) set aside',removed,'m2');}
writeFileSync(S+'cls2.bin',cls);
// stats
const cnt=new Array(9).fill(0);for(let i=0;i<N;i++)cnt[cls[i]]++;
console.log('area m2: bare',cnt[1],'lawn',cnt[2],'park',cnt[3],'plaza',cnt[4],'water',cnt[5],'road',cnt[6],'walk',cnt[7],'bldg',cnt[8]);
// components of empty (1,2)
const lab=new Int32Array(N).fill(-1);const comps=[];const q=new Int32Array(N);
for(let s=0;s<N;s++){if((cls[s]!==1&&cls[s]!==2)||lab[s]>=0)continue;let h=0,t=0;q[t++]=s;lab[s]=comps.length;let A=0,lawn=0,front=0,sx=0,sy=0,x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
 while(h<t){const c=q[h++];A++;if(cls[c]===2)lawn++;const xi=c%W,yi=(c/W)|0;sx+=xi;sy+=yi;x0=Math.min(x0,xi);x1=Math.max(x1,xi);y0=Math.min(y0,yi);y1=Math.max(y1,yi);let fr=false;
  for(const d of [1,-1,W,-W]){const n=c+d;if(n<0||n>=N)continue;const v=cls[n];if(v===7||v===6)fr=true;if((v===1||v===2)&&lab[n]<0){lab[n]=comps.length;q[t++]=n;}}if(fr)front++;}
 comps.push({id:comps.length,A,lawn:+(lawn/A).toFixed(2),front,x:Math.round(X0+sx/A),y:Math.round(Y0+sy/A),bx:[X0+x0,Y0+y0,X0+x1,Y0+y1]});}
// inner thickness: erode count — use distance: approx via A/(perimeter) skip
// nearest road name
const nm=(x,y)=>{let best=null;for(const r of m.roads){if(r.n==null||r.n<0)continue;for(let k=0;k+3<r.p.length;k+=2){const ax=r.p[k],ay=r.p[k+1],dx=r.p[k+2]-ax,dy=r.p[k+3]-ay,l2=dx*dx+dy*dy||1,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/l2)),d=Math.hypot(ax+dx*t-x,ay+dy*t-y);if(!best||d<best.d)best={d,n:m.names[r.n]};}}return best?best.n:'';};
const big=comps.filter(c=>c.A>=80).sort((a,b)=>b.A-a.A);
for(const c of big)c.road=nm(c.x,c.y);
writeFileSync(S+'comps.json',JSON.stringify(big));
writeFileSync(S+'lab.bin',Buffer.from(lab.buffer));
const sum=(a)=>a.reduce((s,c)=>s+c.A,0);
const bins=[[80,300],[300,1000],[1000,3000],[3000,1e9]];
for(const[a,b]of bins){const g=big.filter(c=>c.A>=a&&c.A<b);console.log(`${a}-${b} m2: ${g.length} 块, 共 ${sum(g)} m2, 临街(front>=10m) ${g.filter(c=>c.front>=10).length}`);}
console.log('small <80:',comps.length-big.length,'块', sum(comps)-sum(big),'m2');
for(const c of big.slice(0,40))console.log(c.id,c.A,'lawn',c.lawn,'front',c.front,'@',c.x,c.y,c.road,JSON.stringify(c.bx));
