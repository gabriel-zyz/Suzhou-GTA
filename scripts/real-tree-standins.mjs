// The far stand-in trees against the trees in full under ?real=1 (ISSUES B192, B86's way kind by kind): for each kind,
// from 150 m off and 45 m up over the tile with most of them, on the sun's side, against the sun and across it, the
// scene is drawn with no trees, with that kind in full and with it as stand-ins; what each covers and its mean
// colour (linear) are compared. Prints, per kind, the row for REAL_FAR in src/world/realTrees.ts that would bring the
// stand-ins to the full trees' mean (colour, size), with the ratios found: all near 1 means the table stands.
//
//   node scripts/real-tree-standins.mjs        (starts scripts/shot.mjs: one shooting process at a time)

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const EVAL = String.raw`(async()=>{const g=window.__game,r=g.renderer,gl=r.getContext(),T=g.world.trees,out={};
const names=['Camphor','Plane','Willow','Osmanthus','Pine','Bamboo','Maple','Ginkgo','Shrub','Pot','PlaneStreet','CamphorStreet','Planter','GinkgoGold','GinkgoGoldStreet','CrapeMyrtle','Palm','Metasequoia','GardenPine'];
const near=g.props.near.children, far=g.props.far.children;
const lin=v=>{v/=255;return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4)};
const sd=g.sun.position.clone().sub(g.sun.target.position);const sa=Math.atan2(sd.z,sd.x);
const w=gl.drawingBufferWidth,h=gl.drawingBufferHeight;
const shoot=()=>{r.setRenderTarget(null);r.render(g.scene,g.camera);const b=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,b);return b};
for(let i=0;i<near.length;i++){
  const tiles=near[i].children; if(!tiles.length) continue;
  const kind=T[tiles[0].userData.starts[0]+3]; const name=names[kind];
  let best=tiles[0]; for(const m of tiles) if(m.count>best.count) best=m;
  const C=best.boundingSphere.center.clone();
  g.player.teleport(C.x,-C.z);
  const res={n:best.count,views:[]};
  for(const da of [0.5,Math.PI-0.5, Math.PI/2]){
    const a=sa+da; const put=()=>{g.camera.position.set(C.x+Math.cos(a)*150,45,C.z+Math.sin(a)*150);g.camera.lookAt(C.x,4,C.z);g.camera.updateMatrixWorld(true);};
    for(let k=0;k<4;k++){put();await new Promise(r=>setTimeout(r,250));}
    put();
    const vis=(n,f)=>{near.forEach((gr,j)=>gr.children.forEach(m=>m.visible=(n&&j===i)));
      if(f){g.props.updateFar(g.camera);} far.forEach((m,j)=>{m.visible=!!f&&j===i&&m.count>0;});};
    vis(false,false);const A=shoot(); vis(true,false);const B=shoot(); vis(false,true);g.props.updateFar(g.camera);far.forEach((m,j)=>{m.visible=j===i&&m.count>0;});const Cc=shoot();
    const acc=(X)=>{let n=0,s=[0,0,0];for(let p=0;p<w*h*4;p+=4){if(Math.abs(X[p]-A[p])+Math.abs(X[p+1]-A[p+1])+Math.abs(X[p+2]-A[p+2])>24){n++;s[0]+=lin(X[p]);s[1]+=lin(X[p+1]);s[2]+=lin(X[p+2]);}}return {n,m:s.map(v=>+(v/Math.max(1,n)).toFixed(4))}};
    res.views.push({full:acc(B),far:acc(Cc),farCount:far[i].count});
    near.forEach(gr=>gr.children.forEach(m=>m.visible=false));
  }
  out[name]=res;
}
return out})()`;
const shot = execFileSync('node', ['scripts/shot.mjs', 'tree-standins', '81.8,148.6,2.4', '81.8,178.6,2'], {
  cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26,
  env: { ...process.env, SIZE: '1280x720', QUERY: 'time=16:00&day=170&weather=晴&quality=high&timestop&real=1', EVAL },
});
const d = JSON.parse(shot.split('\n').find((l) => l.startsWith('{')));
const ts = readFileSync(resolve(ROOT, 'src/world/realTrees.ts'), 'utf8');
const cur = {};
for (const m of ts.matchAll(/\[TreeKind\.(\w+)\]: \['(#\w+)', ([\d.]+)\]/g)) cur[m[1]] = [m[2], +m[3]];
const base = { Camphor: '#3f5b29', Plane: '#5b752f', Willow: '#556c2a', Osmanthus: '#3a5628', Pine: '#284025', Bamboo: '#557531', Maple: '#8d381f', CrapeMyrtle: '#8a5f74', Metasequoia: '#4c6a34', Ginkgo: '#758331', GinkgoGold: '#ab8825' };
base.PlaneStreet = base.Plane; base.CamphorStreet = base.Camphor; base.GinkgoGoldStreet = base.GinkgoGold;
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const hex2 = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));
const toHex = (c) => '#' + c.map((v) => Math.round(255 * Math.min(1, Math.max(0, srgb(v)))).toString(16).padStart(2, '0')).join('');
for (const [k, r] of Object.entries(d)) {
  if (!base[k]) continue;
  const [c0, s0] = cur[k] ?? [base[k], 1];
  const F = [0, 0, 0], G = [0, 0, 0]; let nf = 0, ng = 0;
  // Views weigh the same (each a side of the crowns), whatever they cover.
  for (const v of r.views) { for (let i = 0; i < 3; i++) { F[i] += v.full.m[i]; G[i] += v.far.m[i]; } nf += v.full.n; ng += v.far.n; }
  const ratio = F.map((f, i) => f / G[i]);
  const col = hex2(c0).map((v, i) => v * ratio[i]);
  const per = r.views.map((v) => (v.full.m[1] / v.far.m[1]).toFixed(2)).join(' ');
  console.log(`  [TreeKind.${k}]: ['${toHex(col)}', ${(s0 * Math.min(1.3, Math.max(0.9, Math.sqrt(nf / ng)))).toFixed(2)}],  // ratio ${ratio.map((x) => x.toFixed(2)).join(' ')}; G by view ${per}; cover ${(nf / ng).toFixed(2)}`);
}
