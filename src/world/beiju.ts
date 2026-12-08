import * as THREE from 'three';
import type { WorldData } from './types';
import { LAMPS } from './night';

// 人民商场 on 北局 (二级地标, landmarks.md「二级清单：太监弄和北局」; ISSUES B244; 百度全景 2019-04 at_-102_95 h120/h150 and
// at_-94_46, Commons tj_commons_01 2014 / _02 2017). The block itself is the generator's (fillGaps.mjs: the rows' five
// houses and a core, six storeys of cream dry-hung stone, one height, the 太监弄 / 邵磨针巷 corner rounded; the core's
// `rm` the block's outline, its first nine points the arc from 太监弄's front round to 邵磨针巷's, then the south-west,
// south-east and north-east corners). Here what makes it the one building it is:
// - the corner's blue glass, round the arc and a little way along both fronts, from the canopy to the roof, lit faintly
//   from inside after dark;
// - the black louvred canopy band over the ground floor all round, the store's name in gold letters along it at the
//   corner (a pun: 仁民商场, 用户 12-05「商户不要用原名」, ISSUES B226);
// - two round glass lift towers against the 北局 front, a car in each going up and down;
// - one parapet and coping round the whole block and a roof over the rows' and the core's roofs, so it reads as one.

/** The canopy band: from, to (m above the pavement), how far out from the wall. */
const BAND = { z0: 4.55, z1: 5.45, out: 1.25 };
/** The glass runs this far along each straight front past the arc. */
const GLASS_FLANK = 1.6;
/** The parapet round the block: how high over the houses' roofs, how far proud of their walls. */
const PARAPET = { up: 0.98, out: 0.07 };
/** A lift tower: radius, how far its axis stands out from the wall, where along the 北局 front (share of its length). */
// (Its glass against the wall, not into it: off r + 0.05. Stood 0.95 off at first, the drum 0.4 m into the shopfronts,
// their boards, awnings and the people at their doors inside the glass, B244 第三批; the shops give way instead,
// makeRoomForTowers.)
const TOWER = { r: 1.35, off: 1.4, at: [0.3, 0.68], over: 1.6, bandClear: 0.55 };
/** Along the wall either side of a tower's width (m), the mall's stone and no shop opening, awning, board or what stands
 *  at its door: an outside lift shaft stands against blank stone, the shops well clear of it (B244 第七批: at 0.3 m,
 *  then with 0.55 m of stone, 郭师傅运动's front and board read as inside the glass from up the street, rm-foot2, three
 *  blind looks running). */
const TOWER_SHOP_CLEAR = 1.5;
/** Parked vehicles kept this far (m) off a tower's glass: half their width, and a hand's breadth more. */
const PARK_CLEAR = 0.25;
/** Not the store's own name (用户 12-05「商户不要用原名」): the pun B226 settled. */
const NAME = '仁民商场';

type Pt = readonly [number, number];

export function buildBeiju(world: WorldData, heightAt: (x: number, y: number) => number, walls?: { addSolid(c: number[]): void }): THREE.Group {
  const group = new THREE.Group();
  group.name = 'beiju';
  const colliders: number[] = [];
  group.userData.colliders = colliders;
  const core = world.buildings.find((q) => Array.isArray(q.rm));
  const rm = core?.rm;
  if (!core || !Array.isArray(rm) || rm.length !== 24) return group;
  const O: Pt[] = Array.from({ length: 12 }, (_, i) => [rm[2 * i], rm[2 * i + 1]] as const);
  const n = O.length, at = (i: number) => O[((i % n) + n) % n];
  let area = 0;
  for (let i = 0; i < n; i++) { const [ax, ay] = at(i), [bx, by] = at(i + 1); area += ax * by - bx * ay; }
  const sgn = area > 0 ? 1 : -1;
  /** Outward unit normal of edge i (point i to i + 1). */
  const edgeN = (i: number): Pt => { const [ax, ay] = at(i), [bx, by] = at(i + 1), L = Math.hypot(bx - ax, by - ay) || 1; return [(sgn * (by - ay)) / L, (-sgn * (bx - ax)) / L]; };
  /** Point i pushed out d, mitred: the offset outline stays parallel to every edge. */
  const outAt = (i: number, d: number): Pt => {
    const a = edgeN(i - 1), c = edgeN(i), x = a[0] + c[0], y = a[1] + c[1], L = Math.hypot(x, y) || 1, nx = x / L, ny = y / L;
    const k = 1 / Math.max(0.5, nx * c[0] + ny * c[1]);
    return [at(i)[0] + nx * d * k, at(i)[1] + ny * d * k];
  };
  const ground = Math.min(...O.map(([x, y]) => heightAt(x, y)));
  const top = ground + core.h;

  // ---- the lift towers' places on the 北局 front (edge 9: south-west corner to south-east) ----
  const placed = beijuTowers(world);
  if (!placed) return group;
  const { towers, sN } = placed;

  // ---- the canopy band, all round, broken where a tower stands ----
  const posts: Pt[] = [];
  for (const list of [world.lamps, world.lanterns]) for (let i = 0; list && i + 1 < list.length; i += 3) posts.push([list[i], list[i + 1]]);
  const band: number[] = [], bandUv: number[] = [], dark: number[] = [];
  const z0 = ground + BAND.z0, z1 = ground + BAND.z1;
  let run = 0;
  for (let i = 0; i < n; i++) {
    const A = at(i), B = at(i + 1), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const Ao = outAt(i, BAND.out), Bo = outAt(i + 1, BAND.out);
    // The pieces of this edge to draw (in shares of it): all of it but round the towers on edge 9 and round the street's
    // lamp and lantern posts under it (a lantern on 太监弄 stands against the wall at the arc's start: B244).
    const gaps: [number, number][] = [];
    // (Broken well clear of the glass, its two ends closed: cut at the tower's own width the band's ends stood 0.07 m
    // off the floor rings and read as run into the glass drum, B244 第二批 rm-bj, rm-foot1.)
    if (i === 9) for (const t of towers) gaps.push([t.u - TOWER.r - TOWER.bandClear, t.u + TOWER.r + TOWER.bandClear]);
    {
      const ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L, nn = edgeN(i);
      for (const [x, y] of posts) {
        const u = (x - A[0]) * ux + (y - A[1]) * uy, w = (x - A[0]) * nn[0] + (y - A[1]) * nn[1];
        if (u > -0.6 && u < L + 0.6 && w > -0.5 && w < BAND.out + 0.7) gaps.push([u - 0.7, u + 0.7]);
      }
    }
    gaps.sort((p, q) => p[0] - q[0]);
    const pieces: [number, number][] = [];
    {
      let s = 0;
      for (const [g0, g1] of gaps) { const a = g0 / L, b = g1 / L; if (a > s) pieces.push([s, Math.min(1, a)]); s = Math.max(s, b); }
      if (s < 1) pieces.push([s, 1]);
    }
    const broken = gaps.length > 0;
    for (const [f0, f1] of pieces) {
      const lerp = (P: Pt, Q: Pt, f: number): Pt => [P[0] + (Q[0] - P[0]) * f, P[1] + (Q[1] - P[1]) * f];
      const a = lerp(A, B, f0), b = lerp(A, B, f1), ao = lerp(Ao, Bo, f0), bo = lerp(Ao, Bo, f1);
      const u0 = (run + f0 * L) / 3, u1 = (run + f1 * L) / 3;
      // The louvred face (textured), the plain top and underside, ends where it is broken.
      quad(band, [ao[0], ao[1], z0], [bo[0], bo[1], z0], [bo[0], bo[1], z1], [ao[0], ao[1], z1]);
      bandUv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
      quad(dark, [a[0], a[1], z0], [b[0], b[1], z0], [bo[0], bo[1], z0], [ao[0], ao[1], z0]);
      quad(dark, [ao[0], ao[1], z1], [bo[0], bo[1], z1], [b[0], b[1], z1], [a[0], a[1], z1]);
      if (broken) for (const [p, po] of [[a, ao], [b, bo]] as const) quad(dark, [p[0], p[1], z0], [po[0], po[1], z0], [po[0], po[1], z1], [p[0], p[1], z1]);
    }
    run += L;
  }
  group.add(mesh(band, '#ffffff', bandUv, louvreTexture()), mesh(dark, '#1c1d1f'));

  // ---- the corner's blue glass: the arc (points 0–8) and a flank along each front ----
  const glass: number[] = [], glassUv: number[] = [];
  const gz0 = z1, gz1 = top - 0.05;
  {
    // The line it covers: back along 太监弄's front (edge 11, from the north-east corner to the arc), round, on along
    // 邵磨针巷's (edge 8).
    const ne = at(11), a0 = at(0), a8 = at(8), swc = at(9);
    const toward = (P: Pt, Q: Pt, d: number): Pt => { const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]) || 1; return [P[0] + ((Q[0] - P[0]) / L) * d, P[1] + ((Q[1] - P[1]) / L) * d]; };
    const line: { p: Pt; nrm: Pt }[] = [{ p: toward(a0, ne, GLASS_FLANK), nrm: edgeN(11) }];
    for (let i = 0; i <= 8; i++) { const a = edgeN(i - 1), c = edgeN(i), x = a[0] + c[0], y = a[1] + c[1], L = Math.hypot(x, y) || 1; line.push({ p: at(i), nrm: [x / L, y / L] }); }
    line.push({ p: toward(a8, swc, GLASS_FLANK), nrm: edgeN(8) });
    let s = 0;
    for (let k = 0; k + 1 < line.length; k++) {
      const o = 0.04, P = line[k], Q = line[k + 1], L = Math.hypot(Q.p[0] - P.p[0], Q.p[1] - P.p[1]);
      const pa: Pt = [P.p[0] + P.nrm[0] * o, P.p[1] + P.nrm[1] * o], pb: Pt = [Q.p[0] + Q.nrm[0] * o, Q.p[1] + Q.nrm[1] * o];
      quad(glass, [pa[0], pa[1], gz0], [pb[0], pb[1], gz0], [pb[0], pb[1], gz1], [pa[0], pa[1], gz1]);
      const u0 = s / 1.5, u1 = (s + L) / 1.5, v0 = 0, v1 = (gz1 - gz0) / 3.9;
      glassUv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
      s += L;
    }
  }
  const gm = new THREE.MeshLambertMaterial({ map: curtainTexture(), side: THREE.DoubleSide });
  // (Blue, not the warm of the shops: a warm glow over it had turned the glass grey-brown at night, B244.)
  gm.emissive = new THREE.Color('#0b1526');
  gm.onBeforeCompile = (shader) => {
    shader.uniforms.uLamps = LAMPS;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLamps;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps;');
  };
  gm.customProgramCacheKey = () => 'beiju-glass';
  group.add(geo(glass, glassUv, gm));

  // ---- under the canopy round the corner: the store's glass doors in bronze frames (tj_commons_01 _02, at_-102_95) ----
  {
    const shop: number[] = [], shopUv: number[] = [];
    let s = 0;
    for (let i = 0; i < 8; i++) {
      const a = at(i), b = at(i + 1), L = Math.hypot(b[0] - a[0], b[1] - a[1]), na = outAt(i, 0.05), nb = outAt(i + 1, 0.05);
      quad(shop, [na[0], na[1], ground + 0.15], [nb[0], nb[1], ground + 0.15], [nb[0], nb[1], z0], [na[0], na[1], z0]);
      shopUv.push(s / 1.6, 0, (s + L) / 1.6, 0, (s + L) / 1.6, 1, s / 1.6, 0, (s + L) / 1.6, 1, s / 1.6, 1);
      s += L;
    }
    const sm = new THREE.MeshLambertMaterial({ map: doorTexture(), side: THREE.DoubleSide });
    sm.emissive = new THREE.Color('#33281a');
    sm.onBeforeCompile = (shader) => {
      shader.uniforms.uLamps = LAMPS;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLamps;')
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps;');
    };
    sm.customProgramCacheKey = () => 'beiju-doors';
    group.add(geo(shop, shopUv, sm));
  }

  // ---- the name on the band, gold, round the arc from its middle ----
  {
    const chars = [...NAME];
    const cen = circle(at(2), at(4), at(6));
    if (cen) {
      const R = cen.r + BAND.out + 0.03, [mx, my] = at(4), a0 = Math.atan2(my - cen.y, mx - cen.x), gw = 0.95, gh = 0.72;
      const pos: number[] = [], uv: number[] = [];
      chars.forEach((_, k) => {
        const a = a0 + (sgn * ((k - (chars.length - 1) / 2) * gw)) / R, da = (sgn * gw * 0.45) / R;
        const q = (aa: number) => [cen.x + Math.cos(aa) * R, cen.y + Math.sin(aa) * R];
        const L = q(a - da), Rt = q(a + da), y0 = (z0 + z1) / 2 - gh / 2, y1 = y0 + gh;
        quad(pos, [L[0], L[1], y0], [Rt[0], Rt[1], y0], [Rt[0], Rt[1], y1], [L[0], L[1], y1]);
        const u0 = k / chars.length, u1 = (k + 1) / chars.length;
        uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
      });
      const m = new THREE.MeshLambertMaterial({ map: glyphAtlas(chars), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
      m.emissive = new THREE.Color('#6b5522');
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uLamps = LAMPS;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uLamps;')
          .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps;');
      };
      m.customProgramCacheKey = () => 'beiju-name';
      group.add(geo(pos, uv, m));
    }
  }

  // ---- one parapet, coping and roof over the whole block ----
  {
    const stone: number[] = [], cope: number[] = [], roof: number[] = [];
    const p0 = top - 0.1, p1 = top + PARAPET.up;
    for (let i = 0; i < n; i++) {
      const a = outAt(i, PARAPET.out), b = outAt(i + 1, PARAPET.out);
      quad(stone, [a[0], a[1], p0], [b[0], b[1], p0], [b[0], b[1], p1], [a[0], a[1], p1]);
      const ac = outAt(i, PARAPET.out + 0.08), bc = outAt(i + 1, PARAPET.out + 0.08), ai = outAt(i, -0.3), bi = outAt(i + 1, -0.3);
      quad(cope, [ac[0], ac[1], p1], [bc[0], bc[1], p1], [bc[0], bc[1], p1 + 0.12], [ac[0], ac[1], p1 + 0.12]);
      quad(cope, [ac[0], ac[1], p1 + 0.12], [bc[0], bc[1], p1 + 0.12], [bi[0], bi[1], p1 + 0.12], [ai[0], ai[1], p1 + 0.12]);
    }
    // The roof: the outline drawn in a hand, just under the coping (the rows' own parapets and roofs below it).
    const inner = O.map((_, i) => outAt(i, -0.3));
    const tris = THREE.ShapeUtils.triangulateShape(inner.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const [a, b, c] of tris) for (const k of [a, b, c]) roof.push(inner[k][0], p1 - 0.02, -inner[k][1]);
    group.add(mesh(stone, '#d6ccb9'), mesh(cope, '#bdb5a6'));
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(roof, 3));
    rg.computeVertexNormals();
    group.add(new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ color: new THREE.Color('#8e8a83'), side: THREE.DoubleSide })));
  }

  // ---- the two lift towers on 北局 ----
  {
    const frame: number[] = [], tglass: number[] = [];
    const seg = 20, R = TOWER.r, t0 = ground, t1 = top + TOWER.over;
    const ring = (cx: number, cy: number, r: number, za: number, zb: number, out: number[], capTop = false) => {
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2, b = ((k + 1) / seg) * Math.PI * 2;
        const A: Pt = [cx + Math.cos(a) * r, cy + Math.sin(a) * r], B: Pt = [cx + Math.cos(b) * r, cy + Math.sin(b) * r];
        quad(out, [A[0], A[1], za], [B[0], B[1], za], [B[0], B[1], zb], [A[0], A[1], zb]);
        if (capTop) out.push(cx, zb, -cy, B[0], zb, -B[1], A[0], zb, -A[1]);
      }
    };
    for (const t of towers) {
      ring(t.x, t.y, R, t0 + 0.35, t1 - 0.5, tglass);
      // Base, crown and a steel ring at every floor; ten mullions up the glass (six read as rings hung in the air from afar, B244 第三批).
      ring(t.x, t.y, R + 0.12, t0, t0 + 0.35, frame, true);
      ring(t.x, t.y, R + 0.1, t1 - 0.5, t1, frame, true);
      for (let z = t0 + 4.5; z < t1 - 1; z += 4.0) ring(t.x, t.y, R + 0.03, z - 0.09, z + 0.09, frame);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + 0.26, w = 0.05;
        const P = (da: number, r: number): Pt => [t.x + Math.cos(a + da) * r, t.y + Math.sin(a + da) * r];
        const p = P(-w / R, R + 0.04), q = P(w / R, R + 0.04);
        quad(frame, [p[0], p[1], t0 + 0.35], [q[0], q[1], t0 + 0.35], [q[0], q[1], t1 - 0.5], [p[0], p[1], t1 - 0.5]);
      }
      // The car: up and down the shaft, easing in and out, a wait at each end (a different time in each tower).
      const car = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.4, 1.3), new THREE.MeshLambertMaterial({ color: new THREE.Color('#5d5a55') }));
      const ang = Math.atan2(sN[1], sN[0]);
      car.rotation.y = ang;
      car.position.set(t.x, t0 + 1.2, -t.y);
      const lo = t0 + 1.25, hi = top - 4.0 + 1.25, phase = t.u * 3.7;
      car.onBeforeRender = () => {
        const T = (performance.now() / 1000 + phase) % 48;
        // 0–8 s waiting below, 8–24 up, 24–32 waiting above, 32–48 down.
        const ease = (f: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, f)));
        const f = T < 8 ? 0 : T < 24 ? ease((T - 8) / 16) : T < 32 ? 1 : 1 - ease((T - 32) / 16);
        car.position.y = lo + (hi - lo) * f;
      };
      group.add(car);
    }
    const tg = new THREE.MeshLambertMaterial({ color: new THREE.Color('#9ab8c6'), transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    tg.emissive = new THREE.Color('#3a3324');
    tg.onBeforeCompile = (shader) => {
      shader.uniforms.uLamps = LAMPS;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uLamps;')
        .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps;');
    };
    tg.customProgramCacheKey = () => 'beiju-tower';
    group.add(mesh(frame, '#6a6d70'));
    const tm = geo(tglass, null, tg);
    tm.renderOrder = 2;
    group.add(tm);
  }
  // ---- behind each tower, where the shops give way and the band breaks: the block's cream stone down to the pavement ----
  {
    const stone: number[] = [], joint: number[] = [];
    for (const [ax, ay, bx, by, nx, ny] of beijuCladding(world)) {
      const at = (x: number, y: number, d: number, z: number) => [x + nx * d, y + ny * d, z];
      const g = heightAt((ax + bx) / 2, (ay + by) / 2), zb = g + BAND.z1;
      quad(stone, at(ax, ay, CLAD_OUT, g), at(bx, by, CLAD_OUT, g), at(bx, by, CLAD_OUT, zb), at(ax, ay, CLAD_OUT, zb));
      // Its edges back to the wall, and a joint every course (0.6 m).
      for (const [x, y] of [[ax, ay], [bx, by]]) quad(stone, at(x, y, 0, g), at(x, y, CLAD_OUT, g), at(x, y, CLAD_OUT, zb), at(x, y, 0, zb));
      for (let z = g + 0.6; z < zb - 0.1; z += 0.6) quad(joint, at(ax, ay, CLAD_OUT + 0.005, z - 0.012), at(bx, by, CLAD_OUT + 0.005, z - 0.012), at(bx, by, CLAD_OUT + 0.005, z + 0.012), at(ax, ay, CLAD_OUT + 0.005, z + 0.012));
    }
    if (stone.length) group.add(mesh(stone, '#d6ccb9'), mesh(joint, '#a9a091'));
  }
  colliders.push(...beijuTowerColliders(world, heightAt));
  walls?.addSolid(colliders);
  return group;
}

/** The stone behind a tower stands this far (m) proud of the wall: over the dark piers the shops leave there. */
const CLAD_OUT = 0.04;

/**
 * Where the stone goes behind the towers ([ax, ay, bx, by, nx, ny] each, on a house's wall line, n outward): every wall of
 * the block along 北局 over a tower's width and TOWER_SHOP_CLEAR either side (B244 第七批, was the band's break). The shops give way
 * there (makeRoomForTowers) and the ground floor would show the facade's painted shop windows, no door, board or band over
 * them (B244 第四批 rm-foot1, rm-foot2, bj-mouth-in). Pure: buildBeiju draws it, geoChecks tj-bj-clear checks it covers.
 */
export function beijuCladding(world: WorldData): number[][] {
  const placed = beijuTowers(world);
  if (!placed) return [];
  const { towers, sw, sU, sN } = placed, reach = TOWER.r + TOWER_SHOP_CLEAR, out: number[][] = [];
  for (const b of world.buildings) {
    const p = b.p;
    for (let k = 0; k < p.length; k += 2) {
      const ax = p[k], ay = p[k + 1], bx = p[(k + 2) % p.length], by = p[(k + 3) % p.length];
      const ua = (ax - sw[0]) * sU[0] + (ay - sw[1]) * sU[1], ub = (bx - sw[0]) * sU[0] + (by - sw[1]) * sU[1];
      const wa = (ax - sw[0]) * sN[0] + (ay - sw[1]) * sN[1], wb = (bx - sw[0]) * sN[0] + (by - sw[1]) * sN[1];
      if (Math.abs(wa) > 0.8 || Math.abs(wb) > 0.8 || Math.abs(ub - ua) < 0.3) continue;
      for (const t of towers) {
        const lo = Math.max(Math.min(ua, ub), t.u - reach), hi = Math.min(Math.max(ua, ub), t.u + reach);
        if (hi - lo < 0.05) continue;
        const at = (u: number) => { const f = (u - ua) / (ub - ua); return [ax + (bx - ax) * f, ay + (by - ay) * f]; };
        const [x0, y0] = at(lo), [x1, y1] = at(hi);
        out.push([x0, y0, x1, y1, sN[0], sN[1]]);
      }
    }
  }
  return out;
}

/**
 * Where the two lift towers stand on 人民商场's 北局 front (its core's `rm` outline, edge 9: south-west corner to south-east):
 * at shares TOWER.at of it, moved along it up to 4 m clear of the street's lamps, lanterns and trees (B244's first shots
 * had a lantern's head against the west tower's glass); the axis TOWER.off out. Pure: buildBeiju draws them here,
 * makeRoomForTowers clears the shops before them, the checks measure them (geoChecks tj-bj-clear).
 */
export function beijuTowers(world: WorldData): { towers: { u: number; x: number; y: number }[]; sw: Pt; sU: Pt; sN: Pt; sLen: number } | null {
  const core = world.buildings.find((q) => Array.isArray(q.rm));
  const rm = core?.rm;
  if (!core || !Array.isArray(rm) || rm.length !== 24) return null;
  const O: Pt[] = Array.from({ length: 12 }, (_, i) => [rm[2 * i], rm[2 * i + 1]] as const);
  let area = 0;
  for (let i = 0; i < 12; i++) { const [ax, ay] = O[i], [bx, by] = O[(i + 1) % 12]; area += ax * by - bx * ay; }
  const sgn = area > 0 ? 1 : -1;
  const sw = O[9], se = O[10], sLen = Math.hypot(se[0] - sw[0], se[1] - sw[1]);
  const sU: Pt = [(se[0] - sw[0]) / sLen, (se[1] - sw[1]) / sLen], sN: Pt = [sgn * sU[1], -sgn * sU[0]];
  const things: Pt[] = [];
  for (const [list, stride] of [[world.lamps, 3], [world.lanterns, 3], [world.trees, 4]] as const) for (let i = 0; list && i + 1 < list.length; i += stride) things.push([list[i], list[i + 1]]);
  const towerAt = (u: number): Pt => [sw[0] + sU[0] * u + sN[0] * TOWER.off, sw[1] + sU[1] * u + sN[1] * TOWER.off];
  const clear = (p: Pt) => things.every(([x, y]) => Math.hypot(x - p[0], y - p[1]) > TOWER.r + 1.4);
  const towers = TOWER.at.map((f) => {
    let u = f * sLen;
    for (const d of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.5, -2.5, 3, -3, 3.5, -3.5, 4, -4]) if (clear(towerAt(f * sLen + d))) { u = f * sLen + d; break; }
    const [x, y] = towerAt(u);
    return { u, x, y };
  });
  return { towers, sw, sU, sN, sLen };
}

/**
 * The towers to bump into ([x0, y0, x1, y1, top] each, as WallCollider.addSolid takes them): a ring of short walls round
 * each and rings inside it 0.25 m apart, so the base reads solid to whatever is fitted from the colliders (a shop's
 * standing lightbox passed the one ring and stood in the glass, B244) and people walk round it (crowd.ts resolveCircle).
 * buildBeiju adds them; nodeWorld.ts too, for the checks.
 */
export function beijuTowerColliders(world: WorldData, heightAt: (x: number, y: number) => number): number[] {
  const placed = beijuTowers(world), core = world.buildings.find((q) => Array.isArray(q.rm));
  if (!placed || !core) return [];
  const out: number[] = [];
  for (const t of placed.towers) {
    const t1 = heightAt(t.x, t.y) + core.h + TOWER.over;
    for (let r = TOWER.r + 0.12; r > 0.05; r -= 0.25) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2, b = ((k + 1) / 12) * Math.PI * 2;
        out.push(t.x + Math.cos(a) * r, t.y + Math.sin(a) * r, t.x + Math.cos(b) * r, t.y + Math.sin(b) * r, t1);
      }
    }
  }
  return out;
}

/** The towers' radius and how far along the wall either side of it the shops keep clear (for the checks). */
export const TOWER_R = TOWER.r, TOWER_CLEAR = TOWER.r + TOWER_SHOP_CLEAR;

/**
 * Before the shops are laid (main.ts, nodeWorld.ts: before `new Shops`): the shopfronts give way to the lift towers, as
 * on the real 北局 front where the glass shafts stand against blank stone between the shops. B244 第三批: the drum stood
 * 0.4 m into the front, 李家珠宝's and PARIS's boards, OPPA's awning and two people at a door inside its glass. Along the
 * wall over a tower's width and TOWER_SHOP_CLEAR either side: world.shopGaps (no shop unit opens there, shops.ts, so no
 * door, awning, props or shoppers), and the boards there taken out of world.signs. The parked vehicles slid off too.
 */
export function makeRoomForTowers(world: WorldData): void {
  const placed = beijuTowers(world);
  if (!placed) return;
  const { towers, sw, sU, sN } = placed;
  const gaps: number[] = world.shopGaps ?? (world.shopGaps = []);
  const reach = TOWER.r + TOWER_SHOP_CLEAR;
  for (const t of towers) gaps.push(sw[0] + sU[0] * (t.u - reach), sw[1] + sU[1] * (t.u - reach), sw[0] + sU[0] * (t.u + reach), sw[1] + sU[1] * (t.u + reach));
  const S = world.signs;
  for (let i = S.length - 8; i >= 0; i -= 8) {
    const ends = [[S[i], S[i + 1]], [S[i + 2], S[i + 3]]].map(([x, y]) => ({ u: (x - sw[0]) * sU[0] + (y - sw[1]) * sU[1], w: (x - sw[0]) * sN[0] + (y - sw[1]) * sN[1] }));
    if (ends.some((e) => e.w < -0.6 || e.w > 0.8)) continue;
    let u0 = Math.min(ends[0].u, ends[1].u), u1 = Math.max(ends[0].u, ends[1].u);
    // (A board reaching into the stone is cut back to the stone's edge where 2 m or more of it is left, its shop's name
    // kept on its own front; else taken down.)
    if (!towers.some((t) => u1 > t.u - reach && u0 < t.u + reach)) continue;
    for (const t of towers) {
      if (!(u1 > t.u - reach && u0 < t.u + reach)) continue;
      if (u0 >= t.u) u0 = Math.max(u0, t.u + reach);
      else u1 = Math.min(u1, t.u - reach);
    }
    if (u1 - u0 < 2 || towers.some((t) => u1 > t.u - reach + 0.01 && u0 < t.u + reach - 0.01)) { S.splice(i, 8); continue; }
    const at = (u: number, w: number) => [sw[0] + sU[0] * u + sN[0] * w, sw[1] + sU[1] * u + sN[1] * w];
    const f = ends[0].u <= ends[1].u;
    [S[i], S[i + 1]] = at(f ? u0 : u1, ends[0].w);
    [S[i + 2], S[i + 3]] = at(f ? u1 : u0, ends[1].w);
  }
  keepParkedOffTowers(world, towers, sU);
  keepLanternsOffBand(world);
}

/** A lantern lamp's two lanterns (props.ts lanternLampGeometry): this far (m) either way along its arm, this wide. */
export const LANTERN_HEAD = { at: 0.78, half: 0.18, z0: 5.06, z1: 5.95 };
/** The black band round the block's ground floor: how far it stands out from the wall (for the checks). */
export const BAND_OUT = BAND.out;

/**
 * The lantern lamps before the block (world.lanterns, [x, y, arm angle]) turned with their arms along its wall where one
 * lantern stood in the black band (5.06–5.95 m up, the band 4.55–5.45 m and 1.25 m out): at 北局 one 1.21 m off the
 * wall (B244 第七批, rm-bj: by the west tower, its pole 1.99 m out, just past where the band breaks round a post). Along
 * the wall both lanterns clear the band.
 */
function keepLanternsOffBand(world: WorldData): void {
  const L = world.lanterns;
  if (!L) return;
  const walls: number[][] = [];
  for (const b of world.buildings) {
    if (!b.rm) continue;
    const p = b.p;
    for (let k = 0; k < p.length; k += 2) walls.push([p[k], p[k + 1], p[(k + 2) % p.length], p[(k + 3) % p.length]]);
  }
  const reach = BAND.out + LANTERN_HEAD.half + 0.2 + LANTERN_HEAD.at;
  for (let i = 0; i + 2 < L.length; i += 3) {
    let best: { d: number; ux: number; uy: number } | null = null;
    for (const [ax, ay, bx, by] of walls) {
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      const ux = dx / len, uy = dy / len, t = (L[i] - ax) * ux + (L[i + 1] - ay) * uy;
      if (t < -0.5 || t > len + 0.5) continue;
      const d = Math.abs((L[i] - ax) * -uy + (L[i + 1] - ay) * ux);
      if (d < reach && (!best || d < best.d)) best = { d, ux, uy };
    }
    // (Standing under the band, the band is broken round it, buildBeiju: left as it is.)
    if (!best || best.d < BAND.out + 0.7) continue;
    // (Already along it: the arm's reach out from the wall is what counts.)
    const across = Math.abs(Math.cos(L[i + 2]) * -best.uy + Math.sin(L[i + 2]) * best.ux) * LANTERN_HEAD.at;
    if (best.d - across - LANTERN_HEAD.half >= BAND.out + 0.2) continue;
    L[i + 2] = Math.round(Math.atan2(best.uy, best.ux) * 1000) / 1000;
  }
}

/**
 * The vehicles parked by the map (world.vehicles: [x, y, nose angle, type, colour]) slid along 北局 off the towers' glass:
 * an e-bike there had its tail inside the west tower (B244 第二批, rm-foot1: (-40.5, -0.7), 2.06 m from the axis, its back
 * wheel 1.15 m in). Each one's length as a segment along its nose, half its width and PARK_CLEAR kept off the glass;
 * moved along the front in 0.25 m steps, the nearer way first, up to 3 m, clear of the other parked vehicles too. The
 * e-bikes for sale outside the shops are fitted after the towers are in `walls` and keep off them there (shopfronts.ts).
 */
function keepParkedOffTowers(world: WorldData, towers: { x: number; y: number }[], along: Pt): void {
  const v = world.vehicles;
  if (!v) return;
  const size = (type: number) => (type === 0 ? { half: 2.4, side: 1.0 } : { half: 0.9, side: 0.35 });
  const segDist = (x: number, y: number, a: number, half: number, px: number, py: number) => {
    const ux = Math.cos(a), uy = Math.sin(a), t = Math.max(-half, Math.min(half, (px - x) * ux + (py - y) * uy));
    return Math.hypot(x + ux * t - px, y + uy * t - py);
  };
  const inGlass = (x: number, y: number, a: number, type: number) => {
    const s = size(type);
    return towers.some((t) => segDist(x, y, a, s.half, t.x, t.y) < TOWER.r + 0.12 + s.side + PARK_CLEAR);
  };
  const others = (skip: number, x: number, y: number) => {
    for (let j = 0; j + 4 < v.length; j += 5) if (j !== skip && Math.hypot(v[j] - x, v[j + 1] - y) < 0.7) return true;
    return false;
  };
  for (let i = 0; i + 4 < v.length; i += 5) {
    const [x, y, a, type] = [v[i], v[i + 1], v[i + 2], v[i + 3]];
    if (!inGlass(x, y, a, type)) continue;
    // The nearer way out first: away from the tower it is in.
    const t = towers.reduce((p, q) => (Math.hypot(q.x - x, q.y - y) < Math.hypot(p.x - x, p.y - y) ? q : p));
    const first = (x - t.x) * along[0] + (y - t.y) * along[1] >= 0 ? 1 : -1;
    let done = false;
    for (let d = 0.25; d <= 3 && !done; d += 0.25) {
      for (const s of [first, -first]) {
        const nx = x + along[0] * d * s, ny = y + along[1] * d * s;
        if (inGlass(nx, ny, a, type) || others(i, nx, ny)) continue;
        v[i] = Math.round(nx * 10) / 10; v[i + 1] = Math.round(ny * 10) / 10;
        done = true;
        break;
      }
    }
    if (!done) { v.splice(i, 5); i -= 5; }
  }
}

/**
 * The rows of stone balls keeping cars out of 太监弄 and 北局 at 邵磨针巷 (D5 现实表 太监弄 北 -94 桩, 北局 南 -82 桩, 路面表
 * 「口上横一排石球挡车」; 百度全景 2019-04 at_-102_95 h60/h90/h120/h150: across 太监弄's mouth and on round 人民商场's corner
 * along 邵磨针巷's kerb, in front of the blue glass; at_-94_46). Laid as the paved streets' rows (pavedStreets.ts: balls of
 * BALL_RADIUS, about 1.4 m clear between them, so an e-bike goes through and a car does not), handed to PavedStreets so
 * they are drawn, solid, steered round and checked (ball-gaps, balls-on-carriageways) with the rest. Both mouths' stubs
 * are shut to the town's traffic as the balls shut them (`gated`; 北局's already was, RoadData.nt): the 路面表 has no lane
 * in either (车道数 0). Returns [x, y, …] for PavedStreets.balls; `rows` (the checks), each row's [x, y, …] in order. Without
 * `graph` it only lays them out (geoChecks tj-bj-clear).
 */
/** The roads (WorldData.roads index) beijuBalls shut with its rows: their balls stand on the stub on purpose (geoChecks). */
export const ballShutRoads = new Set<number>();

export function beijuBalls(world: WorldData, graph?: { edges: { road: number; gated: boolean; k: number; line: { pts: number[] } }[] }, rows?: number[][]): number[] {
  const out: number[] = [];
  const core = world.buildings.find((q) => Array.isArray(q.rm));
  if (!core || !Array.isArray(core.rm)) return out;
  const arc0: Pt = [core.rm[0], core.rm[1]];
  const named = (name: string) => world.roads.map((r, i) => ({ r, i })).filter(({ r }) => world.names[r.n] === name);
  const sm = named('邵磨针巷');
  if (!sm.length) return out;
  /** The nearest point of 邵磨针巷's centre line, its unit direction there and the distance. */
  const onSm = (x: number, y: number) => {
    let best = { px: 0, py: 0, ux: 0, uy: 0, d: Infinity, w: 8 };
    for (const { r } of sm) for (let j = 0; j + 3 < r.p.length; j += 2) {
      const [ax, ay, bx, by] = r.p.slice(j, j + 4), dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, l = Math.sqrt(l2) || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (l2 || 1))), px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
      if (d < best.d) best = { px, py, ux: dx / l, uy: dy / l, d, w: r.w };
    }
    return best;
  };
  const inHouse = (x: number, y: number) => world.buildings.some((b) => pointIn(b.p, x, y));
  /** The stub of `name` that starts on 邵磨针巷 nearest `near`: its road index, start, unit direction in, half width. */
  const stub = (name: string, near: Pt) => {
    let best: { i: number; o: Pt; u: Pt; hw: number; d: number } | null = null;
    for (const { r, i } of named(name)) {
      if (r.k !== 2) continue;
      for (const end of [0, r.p.length - 2]) {
        const o: Pt = [r.p[end], r.p[end + 1]], q: Pt = end === 0 ? [r.p[2], r.p[3]] : [r.p[end - 2], r.p[end - 1]];
        if (onSm(o[0], o[1]).d > 0.5) continue;
        const d = Math.hypot(o[0] - near[0], o[1] - near[1]), L = Math.hypot(q[0] - o[0], q[1] - o[1]) || 1;
        if (!best || d < best.d) best = { i, o, u: [(q[0] - o[0]) / L, (q[1] - o[1]) / L], hw: r.w / 2, d };
      }
    }
    return best;
  };
  /** From p, straight along (ux, uy), the clear distance before a house, up to `max`. */
  const reach = (p: Pt, ux: number, uy: number, max: number) => { let s = 0; while (s < max && !inHouse(p[0] + ux * (s + 0.1), p[1] + uy * (s + 0.1))) s += 0.1; return s; };
  /** Balls along a polyline, one at each corner, the pieces between split evenly at about BALL_PITCH. */
  const lay = (pts: Pt[]) => {
    const row: Pt[] = [pts[0]];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [a, b] = [pts[k], pts[k + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let n = Math.max(1, Math.round(L / BALL_PITCH));
      while (n > 1 && L / n < BALL_PITCH_MIN) n--;
      for (let m = 1; m <= n; m++) row.push([a[0] + ((b[0] - a[0]) * m) / n, a[1] + ((b[1] - a[1]) * m) / n]);
    }
    // A ball too near a fixture slides along the row toward its neighbour (up to 0.6 m) rather than go: the row's
    // wall end stays shut (a power cabinet stood 0.88 m from the 太监弄 row's first ball).
    const kept: Pt[] = [];
    row.forEach((p, i) => {
      const q = row[i + 1] ?? row[i - 1];
      if (!q) { if (clear(p)) kept.push(p); return; }
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L;
      for (let d = 0; d <= 0.6 + 1e-6; d += 0.1) { const m: Pt = [p[0] + ux * d, p[1] + uy * d]; if (clear(m)) { kept.push(m); return; } }
    });
    return kept;
  };
  /** Not on a fixture already standing there: street furniture, a lamp, a tree (a hydrant stood 0.56 m off the kerb row's end). */
  const clear = ([x, y]: Pt) => {
    for (const [arr, st] of [[world.amenities ?? [], 5], [world.lamps, 3], [world.trees, 4]] as const)
      for (let i = 0; i < arr.length; i += st) if (Math.hypot(arr[i] - x, arr[i + 1] - y) < BALL_CLEAR) return false;
    return true;
  };
  // 太监弄's mouth: across from the north houses' wall to the south kerb, then round 人民商场's corner along 邵磨针巷's
  // east kerb past the glass drum's end.
  const tj = stub('太监弄', arc0);
  const sw: Pt = [core.rm[18], core.rm[19]], arc8: Pt = [core.rm[16], core.rm[17]];
  if (tj) {
    const [ux, uy] = tj.u, nx = -uy, ny = ux, c0: Pt = [tj.o[0] + ux * BALL_IN_MOUTH, tj.o[1] + uy * BALL_IN_MOUTH];
    // (North the way the normal points or the other: the side away from 人民商场.)
    const s = (arc0[0] - c0[0]) * nx + (arc0[1] - c0[1]) * ny < 0 ? 1 : -1;
    // Along 邵磨针巷's east kerb, a ball's width and a little off its carriageway, from abreast of the stub's south edge
    // to past the drum's end (the arc's 邵磨针巷 end), toward the south-west corner.
    const kerbAt = (p: Pt): Pt => { const q = onSm(p[0], p[1]); const ex = -q.uy, ey = q.ux, sgn = (p[0] - q.px) * ex + (p[1] - q.py) * ey > 0 ? 1 : -1, off = q.w / 2 + BALL_KERB; return [q.px + ex * sgn * off, q.py + ey * sgn * off]; };
    // The row across the mouth on the kerb's line, so it turns square into the kerb row at its south end (6 m in, the
    // corner ball stood 1.5 m off both rows: B244 第四批 tj-wmouth).
    const k1 = kerbAt([c0[0] - nx * s * tj.hw, c0[1] - ny * s * tj.hw]);
    const c: Pt = [k1[0] + nx * s * tj.hw, k1[1] + ny * s * tj.hw], north = Math.min(reach(c, nx * s, ny * s, 8) - BALL_WALL, tj.hw + 0.3);
    const pN: Pt = [c[0] + nx * s * north, c[1] + ny * s * north];
    const past: Pt = [arc8[0] + (sw[0] - arc8[0]) * 0.12, arc8[1] + (sw[1] - arc8[1]) * 0.12], k2 = kerbAt(past);
    const row = lay([pN, k1, k2]);
    rows?.push(row.flat());
    for (const [x, y] of row) out.push(x, y);
  }
  // 北局's mouth: straight across, from 人民商场's wall to the stub's far edge.
  const bj = stub('北局', sw);
  if (bj) {
    const [ux, uy] = bj.u, nx = -uy, ny = ux, c: Pt = [bj.o[0] + ux * BALL_IN_MOUTH, bj.o[1] + uy * BALL_IN_MOUTH];
    const s = (sw[0] - c[0]) * nx + (sw[1] - c[1]) * ny > 0 ? 1 : -1, north = reach(c, nx * s, ny * s, 8) - BALL_WALL;
    const row = lay([[c[0] + nx * s * north, c[1] + ny * s * north], [c[0] - nx * s * bj.hw, c[1] - ny * s * bj.hw]]);
    rows?.push(row.flat());
    for (const [x, y] of row) out.push(x, y);
  }
  // Both stubs shut to the town's traffic as the balls shut them.
  const shut = new Set([tj?.i, bj?.i].filter((i): i is number => i != null));
  if (!graph) return out;
  for (const e of graph.edges) if (shut.has(e.road)) e.gated = true;
  for (const i of shut) ballShutRoads.add(i);
  return out;
}

/** The balls: how far in from 邵磨针巷's centre line the rows stand (m), off a wall, off the kerb; pitch along a row. */
const BALL_IN_MOUTH = 6, BALL_WALL = 0.6, BALL_KERB = 0.45, BALL_PITCH = 1.96, BALL_PITCH_MIN = 1.45, BALL_CLEAR = 0.9;

function pointIn(p: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Two triangles a b c, a c d, in map metres (x east, y north, z up) to the scene's (x, height, -north). */
function quad(out: number[], a: number[], b: number[], c: number[], d: number[]): void {
  for (const p of [a, b, c, a, c, d]) out.push(p[0], p[2], -p[1]);
}

function geo(pos: number[], uv: number[] | null, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

function mesh(pos: number[], color: string, uv: number[] | null = null, map: THREE.Texture | null = null): THREE.Mesh {
  return geo(pos, uv, new THREE.MeshLambertMaterial({ color: new THREE.Color(color), side: THREE.DoubleSide, ...(map ? { map } : {}) }));
}

function circle(a: Pt, b: Pt, c: Pt): { x: number; y: number; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-6) return null;
  const s = (p: Pt) => p[0] * p[0] + p[1] * p[1];
  const x = (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d;
  const y = (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
}

/** The canopy's face: near-black horizontal louvres (at_-94_46: a dark slatted band), 3 m to a repeat across. */
function louvreTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#26282b';
  g.fillRect(0, 0, 64, 64);
  for (let k = 0; k < 6; k++) {
    g.fillStyle = '#3a3d41';
    g.fillRect(0, k * 10.7 + 1, 64, 5);
    g.fillStyle = '#141516';
    g.fillRect(0, k * 10.7 + 6, 64, 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The corner's curtain wall: deep blue glass, a light mullion every 1.5 m, a transom at each floor (3.9 m). */
function curtainTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const g = cv.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 64, 128);
  grad.addColorStop(0, '#3d6fa6');
  grad.addColorStop(0.55, '#24507f');
  grad.addColorStop(1, '#1b3e66');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 128);
  // The sky's sheen high on each pane.
  g.fillStyle = 'rgba(190,215,240,0.18)';
  g.fillRect(4, 6, 56, 30);
  g.fillStyle = '#9aa6b1';
  g.fillRect(0, 0, 3, 128);
  g.fillRect(0, 0, 64, 4);
  g.fillStyle = '#5d6a76';
  g.fillRect(0, 60, 64, 2);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The corner's ground floor: tall glass doors and shop windows in bronze frames, a transom, 1.6 m to a bay. */
function doorTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#6e5534';
  g.fillRect(0, 0, 64, 128);
  const grad = g.createLinearGradient(0, 30, 0, 128);
  grad.addColorStop(0, '#4a4f52');
  grad.addColorStop(1, '#2a2d2f');
  g.fillStyle = grad;
  g.fillRect(5, 32, 54, 92);
  g.fillStyle = '#3c4043';
  g.fillRect(5, 6, 54, 20);
  g.fillStyle = 'rgba(230,220,200,0.22)';
  g.fillRect(8, 36, 20, 60);
  g.fillStyle = '#6e5534';
  g.fillRect(30, 32, 4, 92);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The glyphs side by side, gold on clear. */
function glyphAtlas(chars: string[]): THREE.CanvasTexture {
  const cell = 128, cv = document.createElement('canvas');
  cv.width = cell * chars.length; cv.height = cell;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#d8b45c';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `600 ${cell * 0.82}px "PingFang SC", "Hiragino Sans GB", "Songti SC", serif`;
  chars.forEach((ch, k) => g.fillText(ch, cell * (k + 0.5), cell * 0.54));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
