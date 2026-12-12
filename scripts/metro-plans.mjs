// Draw each station plan from above (ISSUES B255): hall grey, paid area
// yellow, corridors blue, flights green (darker = higher), openings black,
// fences red, platforms outlined (B2 blue, B3 magenta), street thresholds as
// red ticks pointing out. Writes data/cache/metro/plans/<station>.png.
//   node scripts/metro-plans.mjs [station…]
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { plan as P, loadEntries, centres, inputFor, cityStations } from './lib/metroPlans.mjs';

const OUT = 'data/cache/metro/plans';
mkdirSync(OUT, { recursive: true });
const entries = loadEntries(),
  c = centres(entries);
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : cityStations;
for (const station of wanted) {
  const p = P.buildPlan(inputFor(station, entries, c));
  const pts = p.strips.flatMap((s) => [
    [s.ax, s.az],
    [s.bx, s.bz],
  ]);
  const half = (d) => (d.line === 1 ? 40 : 60);
  for (const d of p.decks)
    for (const [u, v] of [
      [-half(d), -3],
      [half(d), 15.2],
    ])
      pts.push(Object.values(P.toS(d.pose, u, v)));
  const xs = pts.map((q) => q[0]),
    zs = pts.map((q) => q[1]);
  const x0 = Math.min(...xs) - 6,
    x1 = Math.max(...xs) + 6,
    z0 = Math.min(...zs) - 6,
    z1 = Math.max(...zs) + 6;
  const scale = 1100 / Math.max(x1 - x0, z1 - z0),
    W = Math.ceil((x1 - x0) * scale),
    H = Math.ceil((z1 - z0) * scale);
  const img = Buffer.alloc(W * H * 3, 255);
  const set = (i, j, [r, g, b]) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return;
    const k = (j * W + i) * 3;
    img[k] = r;
    img[k + 1] = g;
    img[k + 2] = b;
  };
  const colour = {
    hall: [205, 205, 205],
    paid: [236, 220, 140],
    walk: [150, 195, 235],
    gallery: [120, 180, 225],
    landing: [60, 140, 70],
    lift: [160, 90, 200],
  };
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const x = x0 + i / scale,
        z = z0 + j / scale;
      let col;
      for (const s of p.strips)
        if (P.inside(s, x, z)) {
          if (s.kind === 'flight') {
            const { t, L } = P.project(s, x, z);
            const h = P.stripHeight(s, t, L);
            col = [40, 200 - h * 8, 60];
          } else col = colour[s.kind] ?? [200, 200, 200];
          if (s.kind === 'hall' && p.paid.some((q) => P.inside(q, x, z))) col = colour.paid;
        }
      for (const d of p.discs) if (Math.hypot(x - d.x, z - d.z) < d.r) col ??= colour.walk;
      if (p.holes.some((o) => P.inside(o, x, z))) col = [20, 20, 20];
      if (col) set(i, j, col);
    }
  const line = (ax, az, bx, bz, rgb, w = 1) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) * scale * 2));
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n,
        z = az + ((bz - az) * k) / n;
      for (let a = -w; a <= w; a++)
        for (let b = -w; b <= w; b++) set(Math.round((x - x0) * scale) + a, Math.round((z - z0) * scale) + b, rgb);
    }
  };
  for (const d of p.decks) {
    const rgb = d.pose.y < -0.5 ? [200, 40, 160] : [30, 90, 200];
    // Platform box: the island between its tracks, or both side platforms
    // with the tracks between them (B255).
    const [v0, v1] = d.side ? [-9.6 - 7.66, 7.66] : [0, 12.2];
    const q = [
      [-half(d), v0],
      [half(d), v0],
      [half(d), v1],
      [-half(d), v1],
    ].map(([u, v]) => P.toS(d.pose, u, v));
    for (let k = 0; k < 4; k++) line(q[k].x, q[k].z, q[(k + 1) % 4].x, q[(k + 1) % 4].z, rgb);
    for (const v of d.side ? [-9.6 - 1.6, 1.6] : [-1.6, 13.8]) {
      const a = P.toS(d.pose, -half(d), v),
        b = P.toS(d.pose, half(d), v);
      line(
        a.x,
        a.z,
        b.x,
        b.z,
        rgb.map((c) => (c + 255) / 2),
        0,
      );
    }
    // Arrow: the way face A's trains run.
    const a = P.toS(d.pose, 0, -1.6),
      b = P.toS(d.pose, -12, -1.6);
    line(a.x, a.z, b.x, b.z, rgb, 2);
  }
  for (const f of p.fences) {
    line(f.ax, f.az, f.bx, f.bz, [220, 30, 30]);
    const L = Math.hypot(f.bx - f.ax, f.bz - f.az);
    for (const t of f.posts) {
      const x = f.ax + ((f.bx - f.ax) * t) / L,
        z = f.az + ((f.bz - f.az) * t) / L;
      line(x, z, x, z, [90, 0, 0], 3);
    }
  }
  for (const c of p.columns) line(c.x, c.z, c.x, c.z, [60, 60, 60], 4);
  for (const d of p.doors) {
    line(d.x, d.z, d.x + d.dx * 4, d.z + d.dz * 4, [230, 20, 20], 2);
    line(d.x - d.dz * 1.5, d.z + d.dx * 1.5, d.x + d.dz * 1.5, d.z - d.dx * 1.5, [230, 20, 20], 1);
  }
  // North arrow with a head: map north in S.
  const n = P.along(Math.PI - p.frame);
  const ox = x0 + 10,
    oz = z0 + 10;
  line(ox, oz, ox + n.x * 8, oz + n.z * 8, [0, 0, 0], 1);
  line(ox + n.x * 8, oz + n.z * 8, ox + n.x * 8, oz + n.z * 8, [0, 0, 0], 4);
  const ppm = `${OUT}/${station}.ppm`;
  writeFileSync(ppm, Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), img]));
  execFileSync('sips', ['-s', 'format', 'png', ppm, '--out', `${OUT}/${station}.png`], { stdio: 'ignore' });
  rmSync(ppm);
  // Map bearing from the first island's centre to each other one.
  const deg = (r) => Math.round(((((r * 180) / Math.PI) % 360) + 360) % 360);
  const centreOf = (d) => P.toS(d.pose, 0, 6.1);
  const a0 = centreOf(p.decks[0]);
  const rel = p.decks.slice(1).map((d) => {
    const c = centreOf(d);
    const compass = deg(Math.PI - (P.heading(c.x - a0.x, c.z - a0.z) + p.frame));
    return `${d.line}号线在${p.decks[0].line}号线的方位 ${compass}°(北0东90)`;
  });
  console.log(station, p.doors.length + '口', ...rel, p.conflicts.length ? '问题：' + p.conflicts.join('；') : '');
}
