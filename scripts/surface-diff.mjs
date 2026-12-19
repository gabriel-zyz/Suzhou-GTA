// 俯视像素核对 (sweep-plan 第 6 步): every 200 m tile of the town drawn from straight above (lib/topDown.mjs: under
// 2 m, no traffic, people, trees, signs), each 0.5 m point's drawn colour sorted into a kind of surface (asphalt,
// paving, pavement, green, water, bare ground) and set against what the map data says is there (the street ribbons
// and their paving, junction fills, pavements, squares, green belts, lawns, water). Points that disagree, away from
// the edges between two kinds, are joined into patches; a patch over AREA m² is a finding, with where it is and
// "drawn as … where the data has …".
//
//   node scripts/surface-diff.mjs                 the whole town; tiles whose data hasn't changed since the last run
//                                                  keep their findings (data/cache/surface-diff/)
//   node scripts/surface-diff.mjs B3              only the tiles over a sweep cell (gate)
//   node scripts/surface-diff.mjs --all           every tile again (--json: a last line for npm run check)
//   node scripts/surface-diff.mjs calibrate x,y … the drawn colours of each kind of surface round those points
//   node scripts/surface-diff.mjs sheet [n] [from] the biggest findings 60 m round each on one picture (FOUND: another list)
//   node scripts/surface-diff.mjs what|who x,y …  what the data has there / which scene object draws the colour
//   node scripts/surface-diff.mjs probe x,y r,g,b which data layers hold the points of a tile drawn that colour
//
// Not judged: buildings, sports grounds, bridges, landings, anything raised, shop rooms, and whatever the building
// chunks draw under the cut (walls, hedges, railings: the tile drawn again without them, the points that change).
// Findings that are right or can't be helped go in scripts/known-spots.json as cat surface-<meant>-<drawn>.
//
// Run outside the sandbox (Chrome's debugging port, ISSUES T12).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openTopDown, ROOT } from './lib/topDown.mjs';
import { AREA, CACHE, codeHash, DRAWN, interior, isKnown, knownSpots, MEANT, MPP, patches, STEP, TILE, tileData, tilesOf } from './lib/surfaceDiff.mjs';

// MAP=<file>: another compact map than public/data's (scripts/lib/topDown.mjs serves it to the game); its own cache and
// output folder, so the public map's tiles stay as they were.
const MAP = process.env.MAP;
const OUT = MAP ? join(ROOT, 'data/cache/surface-diff', `map-${MAP.replace(/[^a-z0-9]+/gi, '_').slice(-60)}`) : join(ROOT, 'data/cache/surface-diff');
mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** In the page: window.__meant(x, y) and window.__diff(cx, cy, half). */
const PAGE = `(() => {
  const g = window.__game, W = g.world, T = g.terrain;
  const inRing = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
  const gridOf = (list) => {
    const grid = new Map();
    for (const q of list) {
      const p = q.p;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
      for (let cx = Math.floor(x0 / 10); cx <= Math.floor(x1 / 10); cx++) for (let cy = Math.floor(y0 / 10); cy <= Math.floor(y1 / 10); cy++) {
        const k = cx + ',' + cy;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(q);
      }
    }
    // (A lawn's holes, hl, are not lawn: B266 moat lawns go round houses and walls.)
    return (x, y) => (grid.get(Math.floor(x / 10) + ',' + Math.floor(y / 10)) ?? []).some((q) => inRing(q.p, x, y) && !(q.hl ?? []).some((h) => inRing(h, x, y)));
  };
  // The sports grounds and courts (civic.ts draws their tracks and courts on the ground; boxes cx, cy, angle, half
  // length, half width, + 2 m of apron), not judged.
  const civicBoxes = [];
  for (const [k, stride] of [['stadium', 7], ['courts', 6]]) { const a = (W.civic ?? {})[k] ?? []; for (let i = 0; i + stride - 1 < a.length; i += stride) { const [cx, cy, an, hl, hw] = a.slice(i, i + 5), c = Math.cos(an), s = Math.sin(an), L = hl + 2, H = hw + 2; civicBoxes.push({ p: [[-L, -H], [L, -H], [L, H], [-L, H]].flatMap(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]) }); } }
  const inCivic = gridOf(civicBoxes);
  // On a street's surface as drawn: Terrain.roadSurfaceAt's ribbons, but square at a street's two ends (the drawn
  // asphalt stops square there; roadSurfaceAt's round caps reach half a width past it), and its junction fills.
  const ends = W.roads.map((r) => [r.p[0], r.p[1], r.p[r.p.length - 2], r.p[r.p.length - 1]]);
  const roadAt = (x, y) => {
    let on = false;
    const r = T.maxRoadHw;
    T.roadGrid.forEachNear(x - r, y - r, x + r, y + r, (i, s) => {
      if (on) return;
      const id = s[i + 4], ax = s[i], ay = s[i + 1], dx = s[i + 2] - ax, dy = s[i + 3] - ay, len2 = dx * dx + dy * dy;
      let t = len2 ? ((x - ax) * dx + (y - ay) * dy) / len2 : 0;
      if (t < 0 || t > 1) {
        const ex = t < 0 ? ax : s[i + 2], ey = t < 0 ? ay : s[i + 3], e = ends[id];
        if ((ex === e[0] && ey === e[1]) || (ex === e[2] && ey === e[3])) return;
        t = Math.min(Math.max(t, 0), 1);
      }
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) <= T.roadHw.get(id)) on = true;
    });
    return on || T.junctionFillAt(x, y);
  };
  // (A dead end of the road graph, one edge at its node, within 6 m: past it a paved street's ground stops square.)
  const deadEnds = g.paved.graph.nodes.filter((n) => n.edges.length === 1);
  const deadEndBy = (x, y) => deadEnds.some((n) => Math.abs(n.x - x) < 6 && Math.abs(n.y - y) < 6);
  const inBuilding = gridOf(W.buildings), inPlaza = gridOf(W.plazas), inGreen = gridOf(W.green), B = W.boundary;
  // (vergeFill's cover behind the pavements and along the lanes, q in decimetres from the first point: a lawn is meant
  // green, the asphalt corner at a lane's mouth asphalt, the rest paved.)
  // (Where two overlap, the one drawn on top: the higher, k 0 raised paving down to k 2 lawn at the ground; not in a hole.)
  const unq = (q) => { const p = [q[0] / 10, q[1] / 10]; for (let i = 2; i < q.length; i += 2) p.push(p[i - 2] + q[i] / 10, p[i - 1] + q[i + 1] / 10); return p; };
  const vergeList = (W.verges ?? []).map((v) => ({ p: unq(v.q), hl: (v.h ?? []).map(unq), m: v.k === 1 || v.k === 2 ? 7 : v.k === 3 && v.a ? 2 : 5, top: [5, 3, 0, v.a ? 2 : 1, 4][v.k] }));
  const vergeGrid = new Map();
  for (const q of vergeList) { const xs = q.p.filter((_, i) => i % 2 === 0), ys = q.p.filter((_, i) => i % 2); for (let cx = Math.floor(Math.min(...xs) / 10); cx <= Math.floor(Math.max(...xs) / 10); cx++) for (let cy = Math.floor(Math.min(...ys) / 10); cy <= Math.floor(Math.max(...ys) / 10); cy++) { const k = cx + ',' + cy; if (!vergeGrid.has(k)) vergeGrid.set(k, []); vergeGrid.get(k).push(q); } }
  const inVerge = (x, y) => (vergeGrid.get(Math.floor(x / 10) + ',' + Math.floor(y / 10)) ?? []).filter((q) => inRing(q.p, x, y) && !q.hl.some((h) => inRing(h, x, y))).sort((a, b) => b.top - a.top)[0];
  // 0 outside the moat; 9 not judged (a building, a sports ground, a bridge, a landing, anything raised, a shop's
  // room), but its edge is an edge;
  // else MEANT's index.
  window.__meant = (x, y) => {
    if (!inRing(B, x, y)) return 0;
    if (inBuilding(x, y) || inCivic(x, y) || T.deckAt(x, y) || g.shops.roomAt(x, y) || T.platformAt(x, y, 1) !== null || T.heightAt(x, y, 100) > 0.6) return 9;
    // (A street carried over a canal with no deck, on a culvert: not judged.)
    if (T.inWater(x, y)) return roadAt(x, y) ? 9 : 1;
    if (g.belts.contains(x, y)) return 6;
    if (roadAt(x, y)) return T.pavingAt(x, y) === 0 ? 2 : 3;
    // (A lane's strip out to the walls, 丙3 R91: an asphalt lane's concrete as its band, a brick or old lane's paving.)
    if (T.onLaneApron?.(x, y)) return T.pavingAt(x, y) === 0 ? 2 : 3;
    // (Square at a dead end, as the ground is drawn: not round past it, (-142,817) r9. Only there: past an edge's end at
    // a joint or a bend the next edge's ribbon and the mitre cover it.)
    if (g.paved.paves(x, y, false) || (g.paved.paves(x, y) && !deadEndBy(x, y))) return 3;
    if (g.pavements.contains(x, y)) return 4;
    // The raised granite apron and the vestibule are paved in the game,
    // including sites originally recorded as earth or grass. Use the same
    // finite polygon as foot support. Still flag exposed ground, turf and
    // water by applying the normal paved-plaza test to the drawn pixels.
    if (inPlaza(x, y) || g.metro?.floors.at(x, y) != null) return 5;
    if (inGreen(x, y)) return 7;
    const v = inVerge(x, y);
    if (v) return v.m;
    return 8;
  };
  // Every STEP m over the tile: the meant kind and the drawn colour, as flat [kind, r, g, b, …] row by row from the
  // south-west corner.
  window.__diff = (cx, cy, half) => {
    const px = Math.round(half * 2 / ${MPP});
    // Drawn twice, the second time without the building chunks: where the two differ something of theirs stands
    // there (a house, a wall, a hedge, a hall, a court's fence; the invariants' business, not the surface's), not judged.
    // (The streamed building details round the tile all built first, whatever the time it takes: else a wall at a
    // lane's end, not yet streamed in, shows the ground under it one run and not the next.)
    g.houseDetails.update(cx, cy, Infinity);
    // Stream this tile's actual pavilions before both passes. A street camera
    // left over from the preceding tile may be outside the visibility radius.
    g.metro?.stream({x:cx,z:-cy});
    const B = g.scene.children.filter((c) => c.name === 'buildings' || c.name === 'building-details'), was = B.map((c) => c.visible);
    window.__td(cx, cy, half, px, true);
    const buf = window.__pixels;
    let bare = buf;
    if (B.length) { B.forEach((c) => { c.visible = false; }); window.__td(cx, cy, half, px, true); bare = window.__pixels; B.forEach((c, i) => { c.visible = was[i]; }); }
    const n = Math.round(half * 2 / ${STEP}), out = new Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = cx - half + (i + 0.5) * ${STEP}, y = cy - half + (j + 0.5) * ${STEP};
      const k = (Math.floor((j + 0.5) * ${STEP} / ${MPP}) * px + Math.floor((i + 0.5) * ${STEP} / ${MPP})) * 4, o = (j * n + i) * 4;
      const covered = buf[k] !== bare[k] || buf[k + 1] !== bare[k + 1] || buf[k + 2] !== bare[k + 2];
      out[o] = covered ? 9 : window.__meant(x, y); out[o + 1] = buf[k]; out[o + 2] = buf[k + 1]; out[o + 3] = buf[k + 2];
    }
    return out;
  };
})()`;

// (No shadows: a house's shadow turns the ground's beige blue-grey, and the colours of a kind of surface are its own.)
const { evaluate, close } = await openTopDown({ shadows: false });
try {
  await evaluate(PAGE);
  const tile = async (cx, cy) => {
    await evaluate(`window.__game.player.teleport(${cx}, ${cy})`);
    await sleep(400);
    return evaluate(`window.__diff(${cx}, ${cy}, ${TILE / 2})`);
  };
  if (args[0] === 'who') {
    // who x,y …: which object draws the colour seen from above at each point (hidden one by one, two levels down).
    for (const a of args.slice(1)) {
      const [x, y] = a.split(',').map(Number);
      await evaluate(`window.__game.player.teleport(${x}, ${y})`);
      await sleep(400);
      console.log(a, JSON.stringify(await evaluate(`(() => { const g = window.__game, px = () => { window.__td(${x}, ${y}, 0.5, 4, true); const b = window.__pixels; return [b[40], b[41], b[42]].join(','); };
        const base = px(), out = [base]; const items = []; g.scene.children.forEach((c) => { if (!c.visible) return; items.push([c, c.name || c.type]); c.children.forEach((d) => d.visible && items.push([d, (c.name || c.type) + '/' + (d.name || d.type) + '#' + c.children.indexOf(d)])); });
        for (const [o, name] of items) { o.visible = false; const v = px(); o.visible = true; if (v !== base) out.push(name + ' → ' + v); } return out; })()`)));
    }
  }
  if (args[0] === 'what') {
    // what x,y …: what the data has and what is drawn (a ray down from under the cut) at those points.
    const pts = args.slice(1).map((a) => a.split(',').map(Number));
    console.log(JSON.stringify(await evaluate(`(async () => { const THREE = await import('/node_modules/three/build/three.module.js'); const g = window.__game, ray = new THREE.Raycaster();
      return ${JSON.stringify(pts)}.map(([x, y]) => { g.player.teleport(x, y); ray.set(new THREE.Vector3(x, 1.95, -y), new THREE.Vector3(0, -1, 0)); const all = []; g.scene.traverseVisible((c) => { if (!c.isMesh) return; try { c.raycast(ray, all); } catch (e) { /* custom geometry */ } }); all.sort((p, q) => p.distance - q.distance);
        const path = (o) => { const out = []; while (o && o !== g.scene) { out.unshift(o.name || o.type); o = o.parent; } return out.join('/'); };
        return [x, y, window.__meant(x, y), all.slice(0, 3).map((h) => path(h.object) + ' @' + h.point.y.toFixed(2)).join(' | '), g.paved.paves(x, y), g.terrain.roadSurfaceAt(x, y)]; }); })()`), null, 1));
  }
  if (args[0] === 'probe') {
    // probe x,y r,g,b [kind]: which layers of the map data hold the points of the tile drawn that colour.
    const [x, y] = args[1].split(',').map(Number), rgb = args[2].split(',').map(Number), want = +(args[3] ?? 8), d = await tile(x, y), n = TILE / STEP, pts = [];
    for (let j = 0; j < n; j += 3) for (let i = 0; i < n; i += 3) { const o = (j * n + i) * 4; if (d[o] === want && interior(d, n, i, j) && rgb.every((v, c) => Math.abs(d[o + 1 + c] - v) < 3)) pts.push([x - TILE / 2 + (i + 0.5) * STEP, y - TILE / 2 + (j + 0.5) * STEP]); }
    const sample = pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 40)) === 0);
    const layers = await evaluate(`(() => { const W = window.__game.world, out = {}; const inRing = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; };
      for (const [x, y] of ${JSON.stringify(sample)}) for (const k of Object.keys(W)) { const a = W[k]; if (!Array.isArray(a)) continue; for (const o of a) { const p = o && (Array.isArray(o.p) ? o.p : Array.isArray(o) && typeof o[0] === 'number' ? o : null); if (p && p.length >= 6 && p.length < 4000 && inRing(p, x, y)) { out[k] = (out[k] ?? 0) + 1; break; } } }
      return out; })()`);
    // And what is drawn there: a ray down from just under the cut.
    const drawn = await evaluate(`(async () => { const THREE = await import('/node_modules/three/build/three.module.js'); const g = window.__game, out = {}, ray = new THREE.Raycaster();
      for (const [x, y] of ${JSON.stringify(sample)}) { ray.set(new THREE.Vector3(x, 1.95, -y), new THREE.Vector3(0, -1, 0)); const all = []; g.scene.traverseVisible((c) => { if (!c.isMesh) return; try { c.raycast(ray, all); } catch (e) { /* custom geometry */ } }); all.sort((p, q) => p.distance - q.distance); const h = all[0];
        let o = h && h.object, path = []; while (o && o !== g.scene) { path.unshift(o.name || o.type); o = o.parent; } const k = path.join('/') + (h ? ' @' + h.point.y.toFixed(2) : ''); out[k] = (out[k] ?? 0) + 1; }
      return out; })()`).catch((e) => String(e).slice(0, 200));
    console.log('画的是：', JSON.stringify(drawn));
    console.log(`${pts.length} 点画成 ${rgb}，抽 ${sample.length} 点落在：`, JSON.stringify(layers), sample.slice(0, 4).map((p) => p.join(',')).join(' '));
  }
  if (args[0] === 'calibrate') {
    const byKind = MEANT.map(() => []);
    for (const a of args.slice(1)) {
      const [x, y] = a.split(',').map(Number), d = await tile(x, y);
      const n = TILE / STEP;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 4; if (d[o] && d[o] < 9 && interior(d, n, i, j)) byKind[d[o]].push([d[o + 1], d[o + 2], d[o + 3]]); }
    }
    const pct = (v, p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
    for (let k = 1; k < MEANT.length; k++) {
      const v = byKind[k];
      if (!v.length) continue;
      const stat = (f) => { const s = v.map(f).sort((a, b) => a - b); return [0.05, 0.25, 0.5, 0.75, 0.95].map((p) => pct(s, p)).join('/'); };
      console.log(`${MEANT[k]} ${v.length} 点  亮度 ${stat(([r, g, b]) => Math.round((r + g + b) / 3))}  R-B ${stat(([r, , b]) => r - b)}  G-R ${stat(([r, g]) => g - r)}  G-B ${stat(([, g, b]) => g - b)}`);
    }
    writeFileSync(join(OUT, 'calibrate.json'), JSON.stringify(byKind.map((v) => v.filter((_, i) => i % 7 === 0))));
  }
  if (args[0] === 'sheet') {
    // sheet [n] [from]: the n biggest findings of the last run (found.json) from the from-th, 60 m round each, on one
    // picture, 4 across, the patch's centre ringed; -> data/cache/surface-diff/sheet-<from>.jpg
    const all = JSON.parse(readFileSync(process.env.FOUND ?? join(OUT, 'found.json'), 'utf8')), N = +(args[1] ?? 12), from = +(args[2] ?? 0);
    const list = all.slice(from, from + N), S = 360, cols = 4, rows = Math.ceil(list.length / cols);
    await evaluate(`window.__sheet = document.createElement('canvas'); window.__sheet.width = ${S * cols}; window.__sheet.height = ${(S + 22) * rows};
      window.__sheetCtx = window.__sheet.getContext('2d'); window.__sheetCtx.fillStyle = '#fff'; window.__sheetCtx.fillRect(0, 0, ${S * cols}, ${(S + 22) * rows});`);
    for (const [n, f] of list.entries()) {
      await evaluate(`window.__game.player.teleport(${f.x}, ${f.y})`);
      await sleep(400);
      const label = `#${from + n} (${f.x},${f.y}) ${f.area}m² ${MEANT[f.meant]}→${DRAWN[f.drawn]}`;
      await evaluate(`new Promise((res) => { const url = window.__td(${f.x}, ${f.y}, 30, ${S}); const img = new Image(); img.onload = () => {
        const c = window.__sheetCtx, x = ${(n % cols) * S}, y = ${Math.floor(n / cols) * (S + 22)};
        c.drawImage(img, x, y + 22); c.strokeStyle = '#f00'; c.lineWidth = 2; c.beginPath(); c.arc(x + ${S / 2}, y + 22 + ${S / 2}, ${Math.max(8, Math.sqrt(f.area) * S / 60)}, 0, 7); c.stroke();
        c.fillStyle = '#000'; c.font = '15px sans-serif'; c.fillText(${JSON.stringify(label)}, x + 4, y + 16); res(); }; img.src = url; })`);
    }
    const url = await evaluate(`window.__sheet.toDataURL('image/jpeg', 0.8)`);
    const file = join(OUT, `sheet-${from}.jpg`);
    writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(file);
  }
  if (!['calibrate', 'probe', 'at', 'sheet', 'what', 'who'].includes(args[0])) {
    const m = JSON.parse(readFileSync(MAP ?? join(ROOT, 'public/data/suzhou-mini.json'), 'utf8'));
    const tiles = tilesOf(m, args.filter((a) => /^[A-H]\d+$/i.test(a)));
    const cacheFile = MAP ? join(OUT, 'tiles.json') : CACHE(ROOT), cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
    const code = codeHash(ROOT), ALL = args.includes('--all');
    let ran = 0;
    const t0 = Date.now();
    for (const t of tiles) {
      const hash = createHash('sha1').update(code).update(tileData(m, t)).digest('hex').slice(0, 12);
      if (!ALL && cache[t.key]?.hash === hash) continue;
      const d = await tile(t.cx, t.cy);
      cache[t.key] = { hash, found: patches(d, t.cx, t.cy) };
      ran++;
      if (ran % 20 === 0) writeFileSync(cacheFile, JSON.stringify(cache));
    }
    writeFileSync(cacheFile, JSON.stringify(cache));
    const found = tiles.flatMap((t) => cache[t.key]?.found ?? []);
    const known = knownSpots(ROOT);
    const fresh = found.filter((f) => !isKnown(known, f));
    const tally = {};
    for (const f of found) { const k = `${MEANT[f.meant]}画成${DRAWN[f.drawn]}`; tally[k] = tally[k] ?? [0, 0]; tally[k][0]++; tally[k][1] += f.area; }
    console.log(`俯视像素核对：${tiles.length} 块，重画 ${ran} 块（${((Date.now() - t0) / 1000).toFixed(0)} 秒），${found.length} 片不一致（≥ ${AREA} m²），白名单外 ${fresh.length} 片`);
    for (const [k, [n, a]] of Object.entries(tally).sort((p, q) => q[1][1] - p[1][1])) console.log(`  ${k}：${n} 片，共 ${a.toFixed(0)} m²`);
    fresh.sort((p, q) => q.area - p.area);
    for (const f of fresh.slice(0, +(process.env.LIST ?? 30))) console.log(`  (${f.x},${f.y}) ${f.area} m² 数据是${MEANT[f.meant]}，画成${DRAWN[f.drawn]}`);
    writeFileSync(join(OUT, 'found.json'), JSON.stringify(fresh));
    if (args.includes('--json')) console.log(JSON.stringify({ tiles: tiles.length, ran, found: found.length, fresh: fresh.length, tally, list: fresh.slice(0, 12).map((f) => `(${f.x},${f.y}) ${f.area} m² 数据是${MEANT[f.meant]}，画成${DRAWN[f.drawn]}`) }));
    process.exitCode = fresh.length ? 1 : 0;
  }
} finally {
  await close();
}
