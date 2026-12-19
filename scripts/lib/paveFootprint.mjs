// Where the game draws its raised pavements, on vergeFill's grid (沿街不留裸地 第二轮): src/world/pavements.ts's own
// pieces and corners (Pavements.contains), as src/dev/nodeWorld.ts builds them, not the roads' bands at full length —
// the runs stop short of the streets and lanes that cross them, at the water, round the corners, and not at all on
// 干将路's river side, and the ground in those gaps (a lane's mouth, a street corner) is what vergeFill has to cover.
// Also the ramps at the runs' free ends (Pavements.ramps), so the ground behind and ahead of each goes with it.
//
//   const fp = paveFootprint(world, { X0, Y0, W, H, C })   (vergeFill; runs the child below once)
//   node scripts/lib/paveFootprint.mjs <in.json> <grid.json> <out.bin> <ramps.json>
//
// fp.at: Uint8Array W×H, 1 where a cell's middle is on a pavement; fp.ramps: [{ k, o, kt, ot, yb }] (the foot's kerb and
// outer corners, the top's, the foot's height).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function paveFootprint(world, grid) {
  const dir = join(ROOT, 'data', 'cache', 'paveFootprint');
  mkdirSync(dir, { recursive: true });
  const inF = join(dir, 'in.json'), gF = join(dir, 'grid.json'), outF = join(dir, 'at.bin'), rF = join(dir, 'ramps.json');
  writeFileSync(inF, JSON.stringify(world));
  writeFileSync(gF, JSON.stringify(grid));
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), inF, gF, outF, rF], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, env: process.env });
  if (r.status !== 0) throw new Error(`paveFootprint 没跑完：${(r.stderr || r.stdout).slice(-1500)}`);
  return { at: new Uint8Array(readFileSync(outF)), ramps: JSON.parse(readFileSync(rF, 'utf8')) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [inF, gF, outF, rF] = process.argv.slice(2);
  const W0 = JSON.parse(readFileSync(inF, 'utf8')), { X0, Y0, W, H, C } = JSON.parse(readFileSync(gF, 'utf8'));
  // (The browser's globals the game's modules touch as they load, as kerbBand.mjs stands them in.)
  globalThis.location ??= { search: '', hash: '', href: 'http://localhost/', pathname: '/' };
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.navigator ??= { userAgent: 'node', language: 'zh-CN', languages: ['zh-CN'] };
  const any = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : any()), apply: () => any(), construct: () => any(), set: () => true });
  globalThis.document ??= any();
  globalThis.window ??= globalThis;
  globalThis.addEventListener ??= () => {};
  globalThis.removeEventListener ??= () => {};
  globalThis.innerWidth ??= 1280; globalThis.innerHeight ??= 720; globalThis.devicePixelRatio ??= 1;
  const quiet = console.info, quietLog = console.log;
  console.info = () => {}; console.log = () => {};
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { buildNodeWorld } = await vite.ssrLoadModule('/src/dev/nodeWorld.ts');
    const g = buildNodeWorld(JSON.parse(JSON.stringify(W0)));
    const at = new Uint8Array(W * H), near = new Uint8Array(W * H);
    // Only the cells near a road are asked (a pavement is never more than its width and a corner's reach off one).
    for (const r of W0.roads) {
      if (r.k === 4) continue;
      const R = r.w / 2 + 6;
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const ax = r.p[k], ay = r.p[k + 1], bx = r.p[k + 2], by = r.p[k + 3], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - X0) / C)), i1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + R - X0) / C));
        const j0 = Math.max(0, Math.floor((Math.min(ay, by) - R - Y0) / C)), j1 = Math.min(H - 1, Math.ceil((Math.max(ay, by) + R - Y0) / C));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = X0 + (i + 0.5) * C, y = Y0 + (j + 0.5) * C, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
          if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= R) near[j * W + i] = 1;
        }
      }
    }
    for (let c = 0; c < W * H; c++) if (near[c] && g.pavements.contains(X0 + ((c % W) + 0.5) * C, Y0 + (Math.floor(c / W) + 0.5) * C)) at[c] = 1;
    writeFileSync(outF, at);
    const rd = (p) => p.slice(0, 2).map((v) => Math.round(v * 1000) / 1000);
    writeFileSync(rF, JSON.stringify(g.pavements.ramps.map((r) => ({ k: rd(r.k), o: rd(r.o), kt: rd(r.kt), ot: rd(r.ot), yb: Math.round(r.yb * 1000) / 1000 }))));
  } finally {
    await vite.close();
    console.info = quiet; console.log = quietLog;
  }
}
