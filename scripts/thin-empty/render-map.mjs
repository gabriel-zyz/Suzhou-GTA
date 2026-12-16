import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module'; const sharp = createRequire('/Users/gabrielchang/Suzhou-GTA/package.json')('sharp');
const S='/Users/gabrielchang/Suzhou-GTA/data/cache/thin-empty/';
const W=2340,H=2670,X0=-1170,Y0=-1420;
const cls=new Uint8Array(readFileSync(S+'cls2.bin'));
// distance from walk/road (BFS, cap 30)
const N=W*H,dist=new Uint8Array(N).fill(255);const q=new Int32Array(N);let h=0,t=0;
for(let i=0;i<N;i++)if(cls[i]===7||cls[i]===6){dist[i]=0;q[t++]=i;}
while(h<t){const c=q[h++];if(dist[c]>=30)continue;for(const d of[1,-1,W,-W]){const n=c+d;if(n<0||n>=N)continue;if(dist[n]===255&&(cls[n]===1||cls[n]===2)){dist[n]=dist[c]+1;q[t++]=n;}}}
let front=0,deep=0;for(let i=0;i<N;i++)if(cls[i]===1||cls[i]===2){if(dist[i]<=12)front++;else deep++;}
console.log('empty within 12 m of pavement',front,'m2; deeper',deep,'m2');
const col={0:[30,30,30],1:[250,250,250],2:[250,250,250],3:[120,180,110],4:[210,200,170],5:[110,160,220],6:[200,200,200],7:[200,200,200],8:[90,90,90],9:[235,235,225]};
const img=Buffer.alloc(N*3);
for(let yi=0;yi<H;yi++)for(let xi=0;xi<W;xi++){const c=yi*W+xi,o=((H-1-yi)*W+xi)*3;let k=col[cls[c]];
 if(cls[c]===1||cls[c]===2){k=dist[c]<=12?(cls[c]===2?[255,190,60]:[255,120,0]):(cls[c]===2?[240,230,150]:[255,215,170]);}
 img[o]=k[0];img[o+1]=k[1];img[o+2]=k[2];}
// thin buildings red
const thin=JSON.parse(readFileSync(S+'thin2.json','utf8')).filter(o=>o.exposed);
for(const o of thin){const r=o.slender?4:3;for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){if(Math.abs(Math.hypot(dx,dy)-r)>0.8)continue;const xi=Math.round(o.x-X0)+dx,yi=Math.round(o.y-Y0)+dy;if(xi<0||yi<0||xi>=W||yi>=H)continue;const p=((H-1-yi)*W+xi)*3;img[p]=o.slender?200:255;img[p+1]=0;img[p+2]=o.slender?200:0;}}
await sharp(img,{raw:{width:W,height:H,channels:3}}).png().toFile(S+'map.png');
await sharp(img,{raw:{width:W,height:H,channels:3}}).resize(1170).png().toFile(S+'map-small.png');
