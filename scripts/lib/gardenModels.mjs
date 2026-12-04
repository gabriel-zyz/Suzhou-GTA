// The Blender garden models (拙政园, 狮子林: scripts/blender/zhuozheng_*.py, shizilin_*.py, ISSUES B206–B215, 园林修一批)
// read in Node the way src/world/beisiModel.ts reads them: every triangle of a .glb with its material's name, in the model's
// metres (x along the gate frame's u, -z its w, y up), and laid in the map by the gate's frame (P in landmarkGates.ts).
// invariants.mjs check 10 asks four things of them (one per rule, not one per symptom):
//   支撑   nothing stands over open water on nothing: a cell of model 0.3 m above the water needs, within SUPPORT m, model
//          reaching down into the water, a bridge deck of the map, or dry ground (a house over the pond on a thin slab, q20);
//   网格   no loose bit of a rock (folds, a face turned back flat on its neighbour, are only counted);
//   压路   no rock in 狮子林's paved walks between ankle and head height (the camera inside stones, szl q14);
//   屋面   a sloping face is roof: a wall or plaster face pitched like a roof is a gable drawn out past its wall (zz q19, q43);
//   石块   no stone cut flat and level on top above the ground: a rock is not a prism (飞瀑, szl q07).
//   廊口   a gallery's ends (拙政园's 水廊, 直廊, 柳阴路曲) open onto the walk, not into another structure's wall (B223).
//   上岸   a walked floor from the bank out over the water is a platform, so the bank wall opens under it (B223).
// (The fourth, trees and buildings, needs the trees as the game leaves them: src/dev/checks.ts unstuck.)
import { readFileSync } from 'node:fs';
import { MeshoptDecoder } from 'meshoptimizer';

await MeshoptDecoder.ready;

export const GARDEN_MODELS = [
  { file: 'zhuozheng-garden', kind: 1 }, { file: 'zhuozheng-gate', kind: 1 },
  { file: 'shizilin-garden', kind: 3 }, { file: 'shizilin-rockery', kind: 3, rock: true },
];
const SUPPORT = 1.2, WATER_LEVEL = -1.5;
// 狮子林's paved walks on the ground round the rockery (shizilin_rockery.py ground_walks): no stone in them (szl q14).
const LION_WALKS = (() => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../src/world/${f}`, import.meta.url), 'utf8'));
  const layout = read('shizilinLayout.json'), garden = read('shizilinGarden.json');
  const ground = [layout.entrance, layout.pond, layout.return, ...['east', 'west', 'south', 'lake', 'halls', 'cypress', 'lotus', 'gallery', 'exit', 'caveApproach', 'branchReturn'].map((k) => garden[k])];
  // The upper stone path's low end, where it leaves the ground (rows [u, w, tread]): the walker's head is near the
  // stones beside it there (the lake stone through the slabs at the fork, day-szl-fork, B216 复发 12-04).
  const upper = layout.upper.filter((r, i, a) => r[2] < 0.7 || (a[i - 1] && a[i - 1][2] < 0.7));
  return ground.map((walk) => walk.map(([u, w]) => [u, w, 0])).concat([upper]);
})();
const CELL = 0.4;

/** Each triangle: [ax,ay,az, bx,by,bz, cx,cy,cz] in the model's own metres (x, y up, z) and its material name. Reads the
 * files scripts/compress-glb.mjs packed (EXT_meshopt_compression, positions as normalised 16-bit integers scaled back by
 * their node) as well as plain exports. */
export function readGlb(path) {
  const b = readFileSync(path);
  const len = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + len).toString());
  const binStart = 20 + len + 8;
  const bin = b.subarray(binStart);
  const views = new Map();
  // A buffer view's bytes: packed ones decoded from the compressed buffer (the GLB's own), plain ones as they are.
  const bytes = (i) => {
    if (views.has(i)) return views.get(i);
    const bv = j.bufferViews[i], packed = bv.extensions?.EXT_meshopt_compression;
    let out;
    if (packed) {
      out = new Uint8Array(packed.count * packed.byteStride);
      const src = bin.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength);
      MeshoptDecoder.decodeGltfBuffer(out, packed.count, packed.byteStride, src, packed.mode, packed.filter ?? 'NONE');
    } else out = new Uint8Array(bin.buffer, bin.byteOffset + (bv.byteOffset ?? 0), bv.byteLength);
    views.set(i, out);
    return out;
  };
  const SIZE = { 5126: 4, 5125: 4, 5123: 2, 5122: 2, 5121: 1, 5120: 1 };
  const NORM = { 5123: 65535, 5122: 32767, 5121: 255, 5120: 127 };
  const view = (acc) => {
    const a = j.accessors[acc], bv = j.bufferViews[a.bufferView], raw = bytes(a.bufferView);
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], size = SIZE[a.componentType];
    const stride = bv.extensions?.EXT_meshopt_compression?.byteStride ?? bv.byteStride ?? comps * size;
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const read = { 5126: (o) => dv.getFloat32(o, true), 5125: (o) => dv.getUint32(o, true), 5123: (o) => dv.getUint16(o, true),
      5122: (o) => dv.getInt16(o, true), 5121: (o) => dv.getUint8(o), 5120: (o) => dv.getInt8(o) }[a.componentType];
    const out = a.componentType === 5126 || a.normalized ? new Float32Array(a.count * comps) : new Uint32Array(a.count * comps);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < comps; c++) {
      const v = read((a.byteOffset ?? 0) + k * stride + c * size);
      out[k * comps + c] = a.normalized ? Math.max(v / NORM[a.componentType], -1) : v;
    }
    return out;
  };
  const meshes = [];
  const walk = (n, parent) => {
    const node = j.nodes[n];
    const t = node.translation ?? [0, 0, 0], s = node.scale ?? [1, 1, 1];
    if (node.rotation && node.rotation.some((v, i) => Math.abs(v - [0, 0, 0, 1][i]) > 1e-6)) throw new Error(`${path}: 节点有旋转，没处理`);
    const T = [parent[0] + t[0], parent[1] + t[1], parent[2] + t[2]];
    if (node.mesh !== undefined) {
      for (const p of j.meshes[node.mesh].primitives) {
        const pos = view(p.attributes.POSITION);
        const idx = p.indices !== undefined ? view(p.indices) : Uint32Array.from({ length: pos.length / 3 }, (_, k) => k);
        const tris = new Float32Array(idx.length * 3);
        for (let k = 0; k < idx.length; k++) for (let c = 0; c < 3; c++) tris[k * 3 + c] = pos[idx[k] * 3 + c] * s[c] + T[c];
        meshes.push({ name: j.meshes[node.mesh].name, material: j.materials?.[p.material]?.name ?? '', tris, idx, pos });
      }
    }
    (node.children ?? []).forEach((c) => walk(c, T));
  };
  j.scenes[j.scene ?? 0].nodes.forEach((n) => walk(n, [0, 0, 0]));
  return meshes;
}

/** Whether a .glb was packed by scripts/compress-glb.mjs (EXT_meshopt_compression in its JSON's extensionsUsed). */
export function packed(path) {
  const b = readFileSync(path);
  return (JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()).extensionsUsed ?? []).includes('EXT_meshopt_compression');
}

/** The checks; `world` the compact map, `terrain` the game's (isOpenWater, deckAt), add(cat, x, y, what). */
export function checkGardenModels(world, terrain, add, dir = 'public/models') {
  const gates = world.scenicGates ?? [];
  const frames = {};
  for (let i = 0; i + 6 < gates.length; i += 7) frames[gates[i + 3]] ??= { ox: gates[i], oy: gates[i + 1], ux: Math.cos(gates[i + 2]), uy: Math.sin(gates[i + 2]) };
  const lines = [];
  for (const { file, kind, rock } of GARDEN_MODELS) {
    const f = frames[kind];
    if (!f) continue;
    let meshes;
    // Packed for the browser (scripts/compress-glb.mjs, ISSUES B222): a fresh Blender export is three to five times the size.
    if (!packed(`${dir}/${file}.glb`)) add('园林模型没压缩', f.ox, f.oy, `${file}.glb：Blender 导出后没跑 node scripts/compress-glb.mjs`);
    try { meshes = readGlb(`${dir}/${file}.glb`); } catch (e) { add('园林模型读不出', f.ox, f.oy, `${file}.glb：${e.message}`); continue; }
    const W = (x, z) => [f.ox + f.ux * x - f.uy * -z, f.oy + f.uy * x + f.ux * -z];
    const seen = new Set();
    const once = (cat, x, y, what, r = 4) => {
      const k = `${cat}|${Math.round(x / r)},${Math.round(y / r)}`;
      if (seen.has(k)) return;
      seen.add(k);
      add(cat, x, y, what);
    };
    // ---- 支撑: the model rasterised in cells, the top and the bottom of what is in each.
    const cells = new Map(), stoneCells = new Map();
    let slivers = 0, sloped = 0, loose = 0, blocks = 0;
    for (const m of meshes) {
      const t = m.tris;
      for (let i = 0; i + 8 < t.length; i += 9) {
        const ax = t[i], ay = t[i + 1], az = t[i + 2], bx = t[i + 3], by = t[i + 4], bz = t[i + 5], cx = t[i + 6], cy = t[i + 7], cz = t[i + 8];
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, n2 = Math.hypot(nx, ny, nz), area = n2 / 2;
        const e1 = Math.hypot(ux, uy, uz), e2 = Math.hypot(vx, vy, vz), e3 = Math.hypot(cx - bx, cy - by, cz - bz), long = Math.max(e1, e2, e3);
        const [mx, my] = W((ax + bx + cx) / 3, (az + bz + cz) / 3), mh = (ay + by + cy) / 3;
        // ---- 屋面: a wall or plaster face pitched as a roof (|n.up| between 0.2 and 0.97), not a sill or a coping's bevel.
        const up = n2 ? Math.abs(ny / n2) : 0, mat = m.material.split('|').pop();
        if ((mat === 'plaster' || mat === 'wall') && area > 0.15 && up > 0.2 && up < 0.97) { sloped++; once('屋面不是瓦', mx, my, `${file} ${m.material} 斜面 ${area.toFixed(2)} m²（像屋面，却是墙的颜色）`); }
        // ---- 石块: a stone's top cut flat and level above the ground is a block, not a rock (飞瀑's prisms, szl q07).
        if ((mat === 'rock' || (rock && mat === 'stone')) && area > 0.25 && up > 0.99 && Math.min(ay, by, cy) > 0.45) { blocks++; once('石块是平顶棱柱', mx, my, `${file} ${m.material} 平顶 ${area.toFixed(2)} m²，${mh.toFixed(1)} m 高`); }
        // Sample the triangle into cells.
        const steps = Math.max(1, Math.ceil(long / (CELL * 0.7)));
        for (let p = 0; p <= steps; p++) for (let q = 0; q <= steps - p; q++) {
          const s = p / steps, r = q / steps;
          const lx = ax + ux * s + vx * r, lz = az + uz * s + vz * r, h = ay + uy * s + vy * r;
          const [x, y] = W(lx, lz), k = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
          const c = cells.get(k);
          if (!c) cells.set(k, { x: (Math.floor(x / CELL) + 0.5) * CELL, y: (Math.floor(y / CELL) + 0.5) * CELL, lo: h, hi: h, name: m.name });
          else { if (h < c.lo) c.lo = h; if (h > c.hi) { c.hi = h; c.name = m.name; } }
          if (rock && m.name.startsWith('Water-eroded')) {
            const o = stoneCells.get(k);
            if (!o) stoneCells.set(k, { lo: h, hi: h, name: m.name });
            else { o.lo = Math.min(o.lo, h); o.hi = Math.max(o.hi, h); }
          }
        }
      }
    }
    // ---- 网格: a loose bit of a rock: a piece of one stone (all its materials' faces, joined where they share a corner)
    // hanging clear of the rest of it.
    if (rock) {
      const byMesh = new Map();
      for (const m of meshes) (byMesh.get(m.name) ?? byMesh.set(m.name, []).get(m.name)).push(m);
      for (const [name, prims] of byMesh) {
        const key = new Map(), parent = [];
        const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
        const id = (x, y, z) => {
          const k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
          let v = key.get(k);
          if (v === undefined) { v = parent.length; parent.push(v); key.set(k, v); }
          return v;
        };
        const tris = [], edges = new Map();
        for (const m of prims) for (let i = 0; i + 8 < m.tris.length; i += 9) {
          const t = m.tris, a = id(t[i], t[i + 1], t[i + 2]), b = id(t[i + 3], t[i + 4], t[i + 5]), c = id(t[i + 6], t[i + 7], t[i + 8]);
          parent[find(b)] = find(a); parent[find(c)] = find(a);
          const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2], vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
          const k = tris.length;
          tris.push([a, Math.min(t[i + 1], t[i + 4], t[i + 7]), t[i], t[i + 2], L ? [nx / L, ny / L, nz / L] : null, L / 2, (t[i + 1] + t[i + 4] + t[i + 7]) / 3]);
          for (const [p, q] of [[a, b], [b, c], [c, a]]) { const e = p < q ? `${p},${q}` : `${q},${p}`; (edges.get(e) ?? edges.set(e, []).get(e)).push(k); }
        }
        // A face folded back flat onto its neighbour (their normals opposite): the surface turned inside out, a paper-thin
        // fin in the air (szl q14: the pits cut deeper than the stone was thick there).
        for (const ts of edges.values()) {
          if (ts.length !== 2) continue;
          const [p, q] = ts.map((k) => tris[k]);
          if (!p[4] || !q[4] || p[5] < 0.01 || q[5] < 0.01 || p[6] < 0.1) continue;
          if (p[4][0] * q[4][0] + p[4][1] * q[4][1] + p[4][2] * q[4][2] > -0.85) continue;
          // (Counted, not stopped: nearly all are the cave vaults' creases, out of sight, before and after the q14 fix alike;
          // the shards in q14 were the camera inside stones set on a walk, which 压路 below stops. ISSUES B216.)
          slivers++;
        }
        const parts = new Map();
        for (const [a, lo, x, z] of tris) { const r = find(a), p = parts.get(r) ?? { n: 0, lo: Infinity, x, z }; p.n++; p.lo = Math.min(p.lo, lo); parts.set(r, p); }
        const sorted = [...parts.values()].sort((a, b) => b.n - a.n);
        for (const p of sorted.slice(1)) if (p.lo > 0.05) { loose++; const [x, y] = W(p.x, p.z); once('园林模型破面', x, y, `${file} ${name} 有一块 ${p.n} 个三角的碎片离开主体悬在 ${p.lo.toFixed(2)} m`, 2); }
      }
    }
    // ---- 支撑: a wall-coloured face up in the air (a gable) stands on something: under each of its corners, in that
    // cell, the model goes on down at least 0.35 m (a gable drawn out past its end wall to the eaves has nothing under
    // its two lower corners: 海棠春坞, zz q19).
    let hanging = 0;
    for (const m of meshes) {
      const mat = m.material.split('|').pop();
      if (mat !== 'plaster' && mat !== 'wall') continue;
      const t = m.tris;
      for (let i = 0; i + 8 < t.length; i += 9) {
        if (Math.min(t[i + 1], t[i + 4], t[i + 7]) < 0.5) continue;
        for (let v = 0; v < 9; v += 3) {
          const [x, y] = W(t[i + v], t[i + v + 2]), h = t[i + v + 1];
          const c = cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
          if (c && c.lo < h - 0.35) continue;
          hanging++;
          once('墙悬空', x, y, `${file} ${m.material}：${h.toFixed(1)} m 高的墙面角下面是空的（山墙比墙宽、悬在墙外）`);
          break;
        }
      }
    }
    // ---- 压路: a stone of the rock model (not the cave vaults or the stepping stones) standing in a paved walk of 狮子林, between ankle and head height (the camera inside it, q14).
    let onWalk = 0;
    if (rock && kind === 3) for (const walk of LION_WALKS) for (let i = 1; i < walk.length; i++) {
      const [au, aw, ah] = walk[i - 1], [bu, bw, bh] = walk[i], L = Math.hypot(bu - au, bw - aw), n = Math.max(1, Math.ceil(L / 0.2));
      for (let j = 0; j <= n; j++) {
        const tread = ah + (bh - ah) * j / n;
        if (tread >= 0.7) continue;
        // The upper path's slabs are two metres wide (sections 1.01 a side): its sides too, 0.6 m out (a stone at the very rim flanks it; the fork stone of the base model reached 0.6 m in), not only the line (the fork stone stood at the edge).
        for (const side of ah || bh ? [-0.6, -0.3, 0, 0.3, 0.6] : [0]) {
          const [x, y] = W(au + (bu - au) * j / n - (bw - aw) / L * side, -(aw + (bw - aw) * j / n + (bu - au) / L * side));
          const c = stoneCells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
          if (c && c.lo < tread + 1.8 && c.hi > tread + 0.15) { onWalk++; once('石头压在园路上', x, y, `${file} ${c.name}：园路上 ${c.lo.toFixed(1)}–${c.hi.toFixed(1)} m 有石头`); }
        }
      }
    }
    // A cell of model over open water, standing 0.3 m above the ground's level (eaves and floors, not lotus or a stone's foot).
    let wet = 0, floating = 0;
    const grounded = (c) => c.lo < WATER_LEVEL + 0.25 || !terrain.isOpenWater(c.x, c.y) || terrain.deckAt(c.x, c.y);
    const near = (c, test) => {
      const R = Math.ceil(SUPPORT / CELL), i0 = Math.floor(c.x / CELL), j0 = Math.floor(c.y / CELL);
      for (let di = -R; di <= R; di++) for (let dj = -R; dj <= R; dj++) {
        if (Math.hypot(di, dj) * CELL > SUPPORT) continue;
        const x = (i0 + di + 0.5) * CELL, y = (j0 + dj + 0.5) * CELL, o = cells.get(`${i0 + di},${j0 + dj}`);
        if (o ? test(o) : !terrain.isOpenWater(x, y) || terrain.deckAt(x, y)) return true;
      }
      return false;
    };
    for (const c of cells.values()) {
      if (c.hi < 0.3 || !terrain.isOpenWater(c.x, c.y) || terrain.deckAt(c.x, c.y)) continue;
      wet++;
      if (near(c, grounded)) continue;
      floating++;
      once('模型悬在水上', c.x, c.y, `${file} ${c.name}：水面上 ${c.hi.toFixed(1)} m 高的部分，${SUPPORT} m 内没有落到水底的台基、柱子或岸`);
    }
    // ---- 廊口: a gallery's way out at either end is not run into another structure's wall (the 倚虹亭 gallery's north end
    // straight into 涵青亭's wall end, a white post in the middle of the walk: B223 blind look). In line with the walk, 1.5 m
    // on, ±0.3 m across (the 水廊 goes through 别有洞天 slanting): no wall of another structure within 0.15 m.
    let blocked = 0;
    if (file === 'zhuozheng-garden') {
      const S = JSON.parse(readFileSync('src/world/zhuozhengStructures.json', 'utf8'));
      const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - ax - dx * t, py - ay - dy * t); };
      for (const [name, spec] of Object.entries(S)) {
        if (!/廊$|柳阴路曲/.test(name) || name.includes('#') || !spec.ring) continue;
        const r = spec.ring, n = r.length / 2;
        const mid = Array.from({ length: n }, (_, i) => [(r[i][0] + r[r.length - 1 - i][0]) / 2, (r[i][1] + r[r.length - 1 - i][1]) / 2]);
        // (The way in at an end: from the station 2 m back, not the next one, which a corner's fillet may turn.)
        const back = (list) => list.find((p) => Math.hypot(p[0] - list[0][0], p[1] - list[0][1]) >= 2) ?? list[list.length - 1];
        for (const [e, q] of [[mid[0], back(mid)], [mid[n - 1], back([...mid].reverse())]]) {
          const L = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1, du = (e[0] - q[0]) / L, dw = (e[1] - q[1]) / L;
          for (const [other, o] of Object.entries(S)) {
            if (other.split('#')[0] === name || !o.walls) continue;
            for (const [a0, b0, a1, b1, h] of o.walls) {
              if (h < 1.2) continue;
              let hit = false;
              for (let s = 0; s <= 1.5 && !hit; s += 0.1) for (let c = -0.3; c <= 0.3 && !hit; c += 0.1) hit = segDist(e[0] + du * s - dw * c, e[1] + dw * s + du * c, a0, b0, a1, b1) < 0.15;
              if (hit) { blocked++; const [x, y] = W(e[0], -e[1]); once('廊口被墙堵', x, y, `${file} ${name} 的一头正对 ${other} 的墙，1.5 m 内走不出去`); }
            }
          }
        }
      }
    }
    // ---- 上岸: a floor people walk that runs from dry ground out over open water is walked as a platform (`landing`), or
    // the pond's 0.8 m bank wall stays shut across it where it meets the water (亭西曲桥 and 见山楼桥 could not be walked
    // onto, found only by walking them, B223). Inside the floor's outline every 0.3 m: some cells dry, some open water.
    let shut = 0;
    if (file === 'zhuozheng-garden') {
      const S = JSON.parse(readFileSync('src/world/zhuozhengStructures.json', 'utf8'));
      const inside = (u, w, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ui, wi] = r[i], [uj, wj] = r[j]; if ((wi > w) !== (wj > w) && u < (uj - ui) * (w - wi) / (wj - wi) + ui) c = !c; } return c; };
      for (const [name, spec] of Object.entries(S)) {
        if (spec.landing || spec.ramp || !spec.ring) continue;
        const us = spec.ring.map((p) => p[0]), ws = spec.ring.map((p) => p[1]);
        let dry = 0, open = 0, at = null;
        for (let u = Math.min(...us); u <= Math.max(...us); u += 0.3) for (let w = Math.min(...ws); w <= Math.max(...ws); w += 0.3) {
          if (!inside(u, w, spec.ring)) continue;
          const [x, y] = W(u, -w);
          if (terrain.isOpenWater(x, y)) { open++; at ??= [x, y]; } else dry++;
        }
        if (dry && open) { shut++; once('廊桥跨岸不通', at[0], at[1], `${file} ${name}：地面一头在岸上一头在水上，没登记成平台（landing），岸墙在水边把它截断`); }
      }
    }
    lines.push(`${file}：${meshes.reduce((n, m) => n + m.tris.length / 9, 0)} 个三角，水上 ${wet} 格、悬空 ${floating}；折回面 ${slivers}，碎片 ${loose}，墙色斜面 ${sloped}，墙角悬空 ${hanging}，平顶石块 ${blocks}，压路 ${onWalk}，廊口堵 ${blocked}，跨岸不通 ${shut}`);
  }
  return lines;
}
