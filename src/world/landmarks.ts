import * as THREE from 'three';
import { canglangBankAt, canglangRubbleAt } from './canglang';
import { BuildingStyle, ROCKERY_STRIDE, type WorldData } from './types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { floatAttributes, gltfLoader } from './beisiModel';
import { SegmentGrid } from './segmentGrid';
import { zhuozhengHaitangBed, zhuozhengLedgeBank, zhuozhengOverWater, zhuozhengPeak, zhuozhengWestRocks } from './zhuozhengVisit';
import { WATER_LEVEL, type Terrain } from './terrain';

// Details that make the landmarks read as themselves: banks of Taihu stone
// (太湖石) round the garden ponds; the gardens' rockeries (假山), ranges of
// piled stone with tall peaks and cave mouths, most of all in 狮子林;
// and at Suzhou Museum the rock-slice landscape (片石假山) standing against a
// white wall across the courtyard pond, like ink mountains on paper, with a
// small glass-roofed pavilion by the water.

/**
 * A Taihu stone (太湖石) about 1 m tall and 0.8 m across, its base at y = 0:
 * three to five craggy lumps stacked off-centre, pinched at the waist and
 * overhanging, so light shows through between them like the stone's
 * water-worn holes. `arch` stands the top lump on two legs: a hole right through.
 */
function taihuStone(seed: number, arch: boolean, lumps = 4): THREE.BufferGeometry {
  let s = seed * 7919 + 104729;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const parts: THREE.BufferGeometry[] = [];
  const lump = (r: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const g = new THREE.DodecahedronGeometry(r, 0);
    const p = g.getAttribute('position');
    // The same corner shared by several faces must move together, or the lump tears open.
    const moved = new Map<string, [number, number, number]>();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!moved.has(key)) moved.set(key, [0.7 + rnd() * 0.55, 0.7 + rnd() * 0.55, 0.7 + rnd() * 0.55]);
      const [a, b, c] = moved.get(key)!;
      p.setXYZ(i, p.getX(i) * a * sx + x, p.getY(i) * b * sy + y, p.getZ(i) * c * sz + z);
    }
    parts.push(g);
  };
  if (arch) {
    lump(0.3, -0.26, 0.28, 0, 0.75, 1.5, 0.9);
    lump(0.28, 0.28, 0.26, 0.04, 0.75, 1.4, 0.9);
    lump(0.36, 0.02, 0.8, 0, 1.5, 0.8, 1.0);
  } else {
    // Big lumps, heavily overlapping, so they read as one water-worn mass with deep folds, not a heap of pebbles.
    let y = 0.2;
    for (let k = 0; k < lumps; k++) {
      // Wide, then a narrow waist, then a heavy head: the classic top-heavy stone.
      const r = k === 1 && lumps > 2 ? 0.24 + rnd() * 0.06 : 0.32 + rnd() * 0.1;
      lump(r, (rnd() - 0.5) * 0.22, y, (rnd() - 0.5) * 0.16, 1 + rnd() * 0.25, 1 + rnd() * 0.5, 0.75 + rnd() * 0.3);
      y += r * (0.8 + rnd() * 0.35);
    }
  }
  const g = mergeGeometries(parts)!;
  // Normalise to 1 m tall, standing on y = 0.
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  g.translate(0, -bb.min.y, 0);
  g.scale(1 / (bb.max.y - bb.min.y), 1 / (bb.max.y - bb.min.y), 1 / (bb.max.y - bb.min.y));
  g.computeVertexNormals();
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    // Grey limestone; dark in the folds and undersides, the odd near-black hole, moss on some tops.
    let shade = 0.4 + rnd() * 0.16;
    const ny = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
    if (ny < -0.2) shade *= 0.5;
    const hole = rnd() < 0.1;
    if (hole) shade = 0.12 + rnd() * 0.08;
    const moss = !hole && ny > 0.55 && rnd() < 0.3;
    for (let k = 0; k < 3; k++) colors.set(moss ? [shade * 0.8, shade * 0.95, shade * 0.62] : [shade, shade * 0.99, shade * 0.95], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const STONE_VARIANTS = 6;
/** Stone shapes: index 0 is an arch, 5 is a squat two-lump stone for pond banks. */
const stoneShape = (v: number) => taihuStone(v + 3, v === 0, v === 5 ? 2 : 3 + (v % 3));

const centroidOf = (p: number[]): [number, number] => {
  let x = 0, y = 0;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
  return [(x * 2) / p.length, (y * 2) / p.length];
};

function inRing(x: number, y: number, p: number[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface Landmarks {
  group: THREE.Group;
  /** The garden stones, in tiles, to be hidden with distance. */
  rocks: THREE.Group;
}

/** 狮子林's waterline bank stones: the longest run of one shape in a row along the shore (the unstuck check's line, ISSUES B216). */
export const lionBankRun = { last: -1, run: 0, longest: 0 };

/** One placed stone: map position, base height, width, height, depth, heading, shape and shade. */
interface Stone { x: number; y: number; z: number; w: number; h: number; d: number; r: number; v: number; shade: number }

interface GardenStoneModels { bank: THREE.BufferGeometry[]; rockery: THREE.BufferGeometry[]; ledge: THREE.BufferGeometry[] }

/** Fine limestone relief, with optional damp tint at a garden pond’s waterline. */
export function limestoneReliefMaterial(dampBank = true, pitted = false): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.customProgramCacheKey = () => pitted ? 'limestone-rockery' : 'limestone';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.ledgeDamp = { value: dampBank ? 1 : 0 };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLedgeWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 ledge = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          ledge = instanceMatrix * ledge;
        #endif
        vLedgeWorld = (modelMatrix * ledge).xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vLedgeWorld;
      uniform float ledgeDamp;
      float ledgeHash(vec3 p) {
        p = fract(p * .1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float ledgeNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(
          mix(mix(ledgeHash(i), ledgeHash(i + vec3(1,0,0)), f.x),
              mix(ledgeHash(i + vec3(0,1,0)), ledgeHash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(ledgeHash(i + vec3(0,0,1)), ledgeHash(i + vec3(1,0,1)), f.x),
              mix(ledgeHash(i + vec3(0,1,1)), ledgeHash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 p = vLedgeWorld;
        float mottling = ledgeNoise(p * 9.4);
        float strata = ledgeNoise(vec3(p.xz * 4.2, (p.y + p.z * .12) * 28.));
        ${pitted ? `
        vec3 veins = p + vec3(mottling, ledgeNoise(p * 11.7), ledgeNoise(p * 5.3)) * .12;
        float px21 = smoothstep(.25, .6, length(fwidth(p)) * 21.);
        float broken = .5 * mix(ledgeNoise(veins * 21.), .5, px21) + .5 * ledgeNoise(veins * 6.3);
        float cavities = 1. - smoothstep(.22, .52, broken);
        // 狮子林's lake rock (ISSUES B219; judge A: "孔和皱纹远比照片少"): bigger water-worn holes, dark inside, and the
        // flowing wrinkles (皱) running down the stone, in the shading, not in more triangles.
        // (第四轮 both judges still: smooth round lumps, few holes, like snow. B220: the holes more, larger and near black
        // inside with a pale worn lip; the wrinkles cut as dark grooves running down the stone.)
        float hole = ledgeNoise(veins * 3.9 + 7.1);
        // (Softer edges and the finest vein term faded out once it is finer than a pixel: hard steps and sub-pixel noise in
        // the relief came out as 2×2-pixel blocks and smeared stripes on the rock face, both judges, B221.)
        float pits = 1. - smoothstep(.17, .33, hole);
        float lip = smoothstep(.27, .32, hole) * (1. - smoothstep(.34, .42, hole));
        float wrinkle = 1. - abs(2. * ledgeNoise(vec3(p.x * 4.4, p.y * 1.1, p.z * 4.4) + mottling * .8) - 1.);
        float groove = 1. - smoothstep(.0, .22, 1. - wrinkle);
        strata = mix(strata, broken, .88);` : ''}
        float grain = ledgeNoise(p * 57.);
        float fine = 1. - smoothstep(.008, .027, length(fwidth(p)));
        float relief = (strata - .5) * .015 + fine * (grain - .5) * .004${pitted ? ' - cavities * .03 - pits * .11 + lip * .03 - groove * .04' : ''};
        float damp = ledgeDamp * (1. - smoothstep(-1.47, -.79, p.y + (mottling - .5) * .19));
        diffuseColor.rgb *= (.73 + .33 * mottling + .27 * strata + fine * .18 * (grain - .5))
          * mix(vec3(1.), vec3(.68,.76,.68), damp)${pitted ? ' * (1. - .32 * cavities) * (1. - .6 * pits) * (1. + .14 * lip) * (1. - .38 * groove)' : ''};`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 along = dFdx(-vViewPosition), across = dFdy(-vViewPosition);
        vec3 a = cross(across, normal), b = cross(normal, along);
        float determinant = dot(along, a);
        vec3 gradient = sign(determinant) * (dFdx(relief) * a + dFdy(relief) * b);
        // The tilt held under about 40°: a steeper one flipped single 2×2 pixel quads dark or light (blocky rock, B221).
        float tilt = length(gradient) / max(abs(determinant), 1e-9);
        gradient *= min(1., .85 / max(tilt, 1e-6));
        normal = normalize(max(abs(determinant), 1e-9) * normal - gradient);`);
  };
  return material;
}

/** Blender stone variants keep their baked limestone colours and rounded normals. */
export async function loadZhuozhengRocks(): Promise<GardenStoneModels | null> {
  if (new URLSearchParams(location.search).get('rocks') === 'old') return null;
  try {
    const { scene } = await gltfLoader().loadAsync(`${import.meta.env.BASE_URL}models/zhuozheng-rocks.glb`);
    const parts = new Map<string, THREE.BufferGeometry>();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) parts.set(o.name, floatAttributes(mesh.geometry).applyMatrix4(o.matrixWorld));
    });
    const group = (part: string) => Array.from({ length: 4 }, (_, i) => parts.get(`${part}-${i}`)!);
    const bank = group('bank'), rockery = group('rockery'), ledge = group('ledge');
    return bank.every(Boolean) && rockery.every(Boolean) ? { bank, rockery, ledge: ledge.filter(Boolean) } : null;
  } catch (error) {
    console.warn('拙政园 stone models not loaded, drawing the old rocks', error);
    return null;
  }
}

export function buildLandmarks(world: WorldData, terrain: Terrain, zhuozheng?: GardenStoneModels | null,
  lionVisit?: { originalRocks: number[]; bankClear(x: number, y: number, r: number): boolean; fallsStones?: readonly (readonly number[])[] }): Landmarks {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const nameOf = (n?: number) => (n != null && n >= 0 ? world.names[n] ?? '' : '');
  // Buildings by coarse cell, to keep rocks out of halls.
  const cells = new Map<string, number[][]>();
  for (const b of world.buildings) {
    const [cx, cy] = centroidOf(b.p);
    const k = `${Math.floor(cx / 50)},${Math.floor(cy / 50)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(b.p);
  }
  const inBuilding = (x: number, y: number, pad: number) => {
    for (let cx = Math.floor((x - 30) / 50); cx <= Math.floor((x + 30) / 50); cx++) {
      for (let cy = Math.floor((y - 30) / 50); cy <= Math.floor((y + 30) / 50); cy++) {
        for (const p of cells.get(`${cx},${cy}`) ?? []) {
          if (inRing(x, y, p) || inRing(x + pad, y, p) || inRing(x - pad, y, p) || inRing(x, y + pad, p) || inRing(x, y - pad, p)) return true;
        }
      }
    }
    return false;
  };
  // Paths, lanes and bridges stay clear of stones.
  const paths = new SegmentGrid(20);
  world.roads.forEach((r) => {
    for (let i = 0; i + 3 < r.p.length; i += 2) paths.add(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2 + (r.b ? 1.2 : 0));
  });
  const onPath = (x: number, y: number, pad: number) => {
    let hit = false;
    paths.forEachNear(x - 8, y - 8, x + 8, y + 8, (i, sg) => {
      if (hit) return;
      const ax = sg[i], ay = sg[i + 1], dx = sg[i + 2] - ax, dy = sg[i + 3] - ay;
      const L2 = dx * dx + dy * dy;
      const t = L2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
      if (Math.hypot(x - ax - dx * t, y - ay - dy * t) < sg[i + 4] + pad) hit = true;
    });
    return hit;
  };
  const nearDeck = (x: number, y: number, d: number) =>
    terrain.deckAt(x, y) || terrain.deckAt(x + d, y) || terrain.deckAt(x - d, y) || terrain.deckAt(x, y + d) || terrain.deckAt(x, y - d);

  const stones: Stone[] = [];
  const clRubble = canglangRubbleAt(world), clGarden = canglangBankAt(world), clBank = (x: number, y: number) => clRubble(x, y) || clGarden(x, y);
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const rk = world.rockeries ?? [];
  // Keep the pond exclusions from before the old proxy hills were removed for play.
  const bankRocks = lionVisit?.originalRocks ?? rk;
  const inRockery = (x: number, y: number, pad: number) => {
    for (let i = 0; i + ROCKERY_STRIDE - 1 < bankRocks.length; i += ROCKERY_STRIDE) if (Math.hypot(bankRocks[i] - x, bankRocks[i + 1] - y) < bankRocks[i + 2] + pad) return true;
    return false;
  };

  // ----- Pond banks of piled Taihu stone (湖石驳岸) -----
  // Low, flattish stones set along the water's edge, overhanging it, in a
  // broken line; now and then a taller one standing up behind. They stop
  // where a path or bridge comes down to the water.
  const gardens = world.green.filter((g) => g.k === 1);
  const zhuozhengGround = gardens.find((g) => nameOf(g.n) === '拙政园');
  const westLedge = zhuozhengLedgeBank(world);
  const hulls = zhuozhengOverWater(world);
  const rockeryStart = STONE_VARIANTS + (zhuozheng?.bank.length ?? 0);
  const ledgeStart = rockeryStart + (zhuozheng?.rockery.length ?? 0);
  for (const g of gardens) {
    const lion = nameOf(g.n) === '狮子林';
    const lionStones = lion ? lionVisit : undefined;
    const bankShape = (v: number) => zhuozheng?.bank.length && (g === zhuozhengGround || lionStones) ? STONE_VARIANTS + v % zhuozheng.bank.length : v;
    const clearWalk = (x: number, y: number, r: number) => lionStones ? lionStones.bankClear(x, y, r) : g !== zhuozhengGround ||
      [[x, y], [x+r, y], [x-r, y], [x, y+r], [x, y-r]].every(([a, b]) => terrain.platformAt(a, b) === null);
    for (const w of world.water.polys) {
      // Ponds wholly or partly in the garden (a stone only goes where it is inside).
      let inside = false;
      for (let i = 0; i < w.p.length && !inside; i += 2) inside = inRing(w.p[i], w.p[i + 1], g.p);
      if (!inside) continue;
      // 拙政园: the islands' shores too (the pond's holes), on a random stream of their own so nothing after moves
      // (中部 island banks were bare straight walls, landmarks.md 拙政园 23).
      const rings = g === zhuozhengGround && zhuozheng?.ledge.length ? [w.p, ...(w.hl ?? [])] : [w.p];
      let resume = seed;
      for (let ri = 0; ri < rings.length; ri++) {
      if (ri === 1) { resume = seed; seed = 4099; }
      const p = rings[ri], n = p.length / 2;
      // Stepping round the whole shore (its edges are often only half a metre long).
      let wide = 0.9 + rnd() * 0.9;
      let next = rnd() * 1.2 + wide * 0.45;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[j * 2], by = p[j * 2 + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 1e-3) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        for (; next < len; next += wide * 0.45 + (wide = 0.9 + rnd() * 0.9) * 0.45) {
          const t = next;
          // Outward is right of a CCW ring's edge; check which side the water is on.
          let ox = uy, oy = -ux;
          if (terrain.inWater(ax + ux * t + ox * 0.6, ay + uy * t + oy * 0.6)) { ox = -ox; oy = -oy; }
          const x = ax + ux * t + ox * 0.05, y = ay + uy * t + oy * 0.05;
          const gap = rnd() < (lion ? 0.05 : 0.1);
          const layered = g === zhuozhengGround && !!zhuozheng?.ledge.length && westLedge?.(x, y);
          const standard = !gap && !onPath(x, y, 0.6);
          if ((layered || standard) && inRing(x, y, g.p) &&
              !nearDeck(x, y, 1.5) && !inBuilding(x, y, 0.5) && !inRockery(x, y, 0.5)) {
            const rngBeforeStone = seed;
            const heading = Math.atan2(uy, ux) + (rnd() - 0.5) * 0.4;
            // A rough lip of stone over the top of the bank, and a row of squat stones down at the water hiding its masonry.
            const upper = { x, y, z: -0.55, w: wide * 1.1, h: 0.85 + rnd() * (lion ? 0.7 : 0.45), d: 1 + rnd() * 0.5, r: heading, v: bankShape(rnd() < 0.5 ? 5 : 1 + Math.floor(rnd() * 4)), shade: 0.9 + rnd() * 0.2 };
            const lower = { x: x - ox * 0.45, y: y - oy * 0.45, z: WATER_LEVEL - 0.4, w: wide * 1.2, h: 1.1 + rnd() * 0.3, d: 1.1, r: heading + (rnd() - 0.5) * 0.3, v: lionStones ? bankShape(5) : 5, shade: 0.75 + rnd() * 0.15 };
            if (lionStones && zhuozheng?.bank.length) {
              // 狮子林: the bank stones' shapes by where they stand, so no one shape runs on down the shore (szl q26, ISSUES B216).
              const shape = Math.floor(Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453));
              upper.v = bankShape(shape);
              lower.v = bankShape(shape + 1 + (shape >> 4) % (zhuozheng.bank.length - 1 || 1));
              // The crest along the top of the wall in the rockery's craggy lake stones, their size and turn by place: as
              // the bank's round stones they read as a row of pillows laid along a dressed wall (both judges, ISSUES B219).
              if (zhuozheng.rockery.length) {
                upper.v = rockeryStart + shape % zhuozheng.rockery.length;
                upper.w *= 0.7 + (shape % 5) * 0.16;
                upper.h *= 0.55 + ((shape >> 3) % 7) * 0.15;
                upper.d *= 0.8 + ((shape >> 6) % 4) * 0.12;
                upper.r += (shape % 13) * 0.48;
                upper.z += ((shape >> 2) % 3) * 0.12 - 0.1;
              }
            }
            if (layered && zhuozheng) {
              // The shallow crest rests on wider, offset footing stones at the waterline.
              const variant = Math.floor(wide * 11) % zhuozheng.ledge.length;
              upper.x -= ox * 0.19;
              upper.y -= oy * 0.19;
              const bed = Math.sin(x * 1.73 + y * 0.47) * 0.071 + Math.sin(x * 0.37 - y * 1.86) * 0.047;
              upper.z = -0.57 + bed;
              upper.h *= 0.54 + bed * 0.62;
              upper.w *= 1.20;
              upper.v = ledgeStart + variant;
              lower.x += ox * 0.17 + ux * 0.23;
              lower.y += oy * 0.17 + uy * 0.23;
              lower.z = WATER_LEVEL - 0.20;
              lower.w *= 1.28;
              lower.h *= 1.09;
              lower.v = ledgeStart + (variant + 1) % zhuozheng.ledge.length;
              lower.shade *= 0.81;
            }
            // (None under 香洲's hull or 芙蓉榭's platform: their stone base is the bank there, ISSUES B218.)
            const hull = g === zhuozhengGround && !!hulls?.(x, y);
            // 拙政园's piled banks (landmarks.md 拙政园 23; ISSUES B220): both judges read the shore as one even brown
            // cliff, its top a level line. Here, by place only (the shared stream above stays as it was): the crest stones
            // stand at uneven heights and some lean out; a middle course steps down to just over the water, offset from
            // the crest; and here and there a broad flat stone (石矶) juts out into the pond, its top a hand over the water.
            const piled = !hull && g === zhuozhengGround && (standard || layered) && !!zhuozheng?.rockery.length;
            if (piled && zhuozheng) {
              const hash = (k: number) => { const v = Math.sin(x * (12.9898 + k) + y * (78.233 - k * 3.1)) * 43758.5453; return v - Math.floor(v); };
              upper.z += (hash(1) - 0.5) * 0.4;
              upper.h *= 0.7 + hash(2) * 0.75;
              upper.x -= ox * hash(3) * 0.3;
              upper.y -= oy * hash(3) * 0.3;
              const step = 0.55 + hash(4) * 0.4, along = (hash(5) - 0.5) * 0.7;
              stones.push({ x: x - ox * step + ux * along, y: y - oy * step + uy * along, z: WATER_LEVEL - 0.3, w: wide * (0.75 + hash(6) * 0.5),
                h: 0.6 + hash(7) * 0.45, d: 0.9 + hash(8) * 0.4, r: heading + (hash(9) - 0.5) * 0.9,
                v: rockeryStart + Math.floor(hash(10) * 97) % zhuozheng.rockery.length, shade: 0.8 + hash(11) * 0.15 });
              if (hash(12) > 0.8) {
                const out = 1.1 + hash(13) * 0.5;
                stones.push({ x: x - ox * out, y: y - oy * out, z: WATER_LEVEL - 0.42, w: 1.5 + hash(14) * 0.7, h: 0.5, d: 1.2 + hash(15) * 0.4,
                  r: heading + (hash(16) - 0.5) * 0.6, v: bankShape(Math.floor(hash(17) * 31)), shade: 0.9 });
              }
            }
            // (沧浪亭's own bank and on west of it: its rubble face from canglang.ts drawRubbleRun; the stream above runs on as it was, B247.)
            const own = clBank(x, y);
            if (!hull && !own && clearWalk(upper.x, upper.y, upper.w * 0.62)) stones.push(upper);
            if (!hull && !own) stones.push(lower);
            if (lionStones) {
              const run = lionBankRun.last === lower.v ? lionBankRun.run + 1 : 1;
              Object.assign(lionBankRun, { last: lower.v, run, longest: Math.max(lionBankRun.longest, run) });
            }
            // A standing stone behind, here and there.
            const bx2 = x + ox * 1.2, by2 = y + oy * 1.2;
            if (rnd() < (lion ? 0.22 : 0.08) && !terrain.inWater(bx2, by2) && inRing(bx2, by2, g.p) && !onPath(bx2, by2, 0.8) && !inBuilding(bx2, by2, 0.6)) {
              const sz = 0.9 + rnd() * 0.5;
              const standing = { x: bx2, y: by2, z: -0.1, w: sz, h: sz * (1.3 + rnd() * 0.7), d: sz * 0.85, r: rnd() * Math.PI * 2, v: bankShape(Math.floor(rnd() * 5)), shade: 0.9 + rnd() * 0.2 };
              if (!layered && !own && clearWalk(bx2, by2, sz * 0.66)) stones.push(standing);
            }
            if (!standard) seed = rngBeforeStone;
          }
        }
        next -= len;
      }
      }
      if (rings.length > 1) seed = resume;
    }
  }
  // (沧浪亭's south bank is its rubble face, drawn with the bank: canglang.ts drawRubbleRun, ISSUES B247 第二批.)
  const bankStones = stones.length;

  // ----- Rockeries (假山) -----
  // Not one heap but a range: two to four craggy hills of stacked stones, each
  // narrowing upward in uneven tiers, the main one crowned by tall slender
  // peaks (石峰) and a stone arch or two near the foot, like a cave mouth.
  for (let i = 0; i + ROCKERY_STRIDE - 1 < rk.length; i += ROCKERY_STRIDE) {
    const [x, y, R, H, sd] = rk.slice(i, i + ROCKERY_STRIDE);
    seed = 1000 + sd * 7;
    const z = terrain.heightAt(x, y, 0);
    if (zhuozheng && zhuozhengGround && inRing(x, y, zhuozhengGround.p)) {
      const v = rockeryStart + sd % zhuozheng.rockery.length;
      stones.push({ x, y, z: z - 0.075, w: R, h: H * (sd % 4 === 1 ? 1.30 : 1.16), d: R, r: sd * 2.399963, v, shade: 0.94 });
      continue;
    }
    const put = (px: number, py: number, base: number, w: number, h: number, v = 1 + Math.floor(rnd() * 4)) => {
      if (onPath(px, py, 0.2) || nearDeck(px, py, 0.5)) return;
      stones.push({ x: px, y: py, z: z + base, w, h, d: w * (0.75 + rnd() * 0.3), r: rnd() * Math.PI * 2, v, shade: 0.85 + rnd() * 0.25 });
    };
    const hills = 2 + Math.floor(rnd() * 3);
    const a0 = rnd() * Math.PI * 2;
    for (let k = 0; k < hills; k++) {
      const main = k === 0;
      const ang = a0 + (k / hills) * Math.PI * 2 + (rnd() - 0.5) * 0.8;
      const dist = main ? R * rnd() * 0.15 : R * (0.35 + rnd() * 0.15);
      const hr = main ? R * (0.55 + rnd() * 0.1) : R * (0.32 + rnd() * 0.15);
      const hh = main ? H : H * (0.45 + rnd() * 0.3);
      const cx = x + Math.cos(ang) * dist, cy = y + Math.sin(ang) * dist;
      const tiers = Math.max(2, Math.ceil(hh / 1.2));
      for (let j = 0; j < tiers; j++) {
        const f = j / tiers;
        const rr = hr * (1 - f * 0.8);
        const zz = hh * f;
        const lift = hh / tiers;
        // A big filler at the heart of the tier, so no daylight shows through the hill.
        put(cx + (rnd() - 0.5) * rr * 0.3, cy + (rnd() - 0.5) * rr * 0.3, zz - 0.3, rr * 1.5, lift * 1.9);
        const count = Math.max(2, Math.round((Math.PI * 2 * rr) / 2.1));
        for (let m = 0; m < count; m++) {
          const b = (m / count) * Math.PI * 2 + rnd() * 0.5;
          const d = rr * (0.68 + rnd() * 0.25);
          const w = 1.6 + rnd() * 1.1;
          put(cx + Math.cos(b) * d, cy + Math.sin(b) * d, zz - 0.25 - rnd() * 0.3, w, lift * (1.3 + rnd() * 0.9));
        }
      }
      // Peaks.
      const peaks = main ? 1 + Math.floor(rnd() * 3) : rnd() < 0.5 ? 1 : 0;
      for (let m = 0; m < peaks; m++) {
        const w = 1.0 + rnd() * 0.6;
        put(cx + (rnd() - 0.5) * hr * 0.5, cy + (rnd() - 0.5) * hr * 0.5, hh * 0.75, w, w * (1.6 + rnd() * (main ? 1.4 : 0.8)), 1 + Math.floor(rnd() * 4));
      }
      // A cave mouth: an arched stone at the foot, facing out.
      if (main || rnd() < 0.4) {
        const b = rnd() * Math.PI * 2;
        put(cx + Math.cos(b) * hr * 0.85, cy + Math.sin(b) * hr * 0.85, -0.1, 1.6 + rnd() * 0.6, 1.5 + rnd() * 0.6, 0);
      }
    }
    // Loose stones at the foot, inside the rockery's own footprint.
    for (let k = 0; k < 4; k++) {
      const b = rnd() * Math.PI * 2, d = R * (0.85 + rnd() * 0.12);
      put(x + Math.cos(b) * d, y + Math.sin(b) * d, -0.05, 0.5 + rnd() * 0.4, 0.4 + rnd() * 0.5, 5);
    }
  }

  // ----- Single named peaks (瑞云峰 in 织造署's garden, ISSUES B60): one tall water-worn stone, its waist narrow
  // and its head broad, on a heap of squat stones by the water. -----
  const pk = world.civic?.peaks ?? [];
  for (let i = 0; i + 3 < pk.length; i += 4) {
    const [x, y, H, head] = pk.slice(i, i + 4);
    seed = 5000 + i * 13;
    const z = Math.min(terrain.heightAt(x, y, 0), 0.05);
    for (let k = 0; k < 5; k++) {
      const b = (k / 5) * Math.PI * 2 + rnd() * 0.6, d = 0.9 + rnd() * 0.5;
      stones.push({ x: x + Math.cos(b) * d, y: y + Math.sin(b) * d, z: z - 0.3, w: 1.4 + rnd() * 0.8, h: 0.8 + rnd() * 0.5, d: 1.2 + rnd() * 0.6, r: rnd() * Math.PI * 2, v: 5, shade: 0.8 + rnd() * 0.2 });
    }
    stones.push({ x, y, z: z + 0.3, w: 1.5, h: H * 0.55, d: 1.1, r: head, v: 2, shade: 0.95 });
    stones.push({ x: x + 0.15, y: y - 0.1, z: z + 0.3 + H * 0.48, w: 2.0, h: H * 0.5, d: 1.3, r: head + 0.4, v: 4, shade: 1.0 });
  }

  // 缀云峰 (拙政园, ISSUES B217): one tall water-worn peak on a heap of the garden's own rockery stones.
  const cloudPeak = zhuozheng?.rockery.length ? zhuozhengPeak(world) : null;
  if (cloudPeak && zhuozheng) {
    const [x, y] = cloudPeak, z = terrain.heightAt(x, y, 0);
    seed = 7717;
    for (let k = 0; k < 5; k++) {
      const b = (k / 5) * Math.PI * 2 + rnd() * 0.5, d = 0.95 + rnd() * 0.35;
      stones.push({ x: x + Math.cos(b) * d, y: y + Math.sin(b) * d, z: z - 0.1, w: 0.9 + rnd() * 0.4, h: 0.8 + rnd() * 0.5, d: 0.9 + rnd() * 0.4,
        r: rnd() * Math.PI * 2, v: rockeryStart + k % zhuozheng.rockery.length, shade: 0.88 + rnd() * 0.1 });
    }
    // (Slimmer and taller, a wider cloud head leaning out over it, a waist stone: zz q10 read one plain grey lump; B219.)
    stones.push({ x, y, z: z + 0.2, w: 0.95, h: 5.0, d: 0.8, r: 0.7, v: rockeryStart + 1 % zhuozheng.rockery.length, shade: 0.98 });
    stones.push({ x: x + 0.25, y: y - 0.1, z: z + 1.9, w: 1.05, h: 1.4, d: 0.75, r: 3.4, v: rockeryStart + 3 % zhuozheng.rockery.length, shade: 0.9 });
    stones.push({ x: x + 0.2, y: y - 0.05, z: z + 4.0, w: 1.85, h: 1.55, d: 1.2, r: 2.1, v: rockeryStart + 2 % zhuozheng.rockery.length, shade: 1.02 });
  }

  // 海棠春坞's rockery flower bed (ISSUES B219): lake stones on the bed the garden model draws, 0.42 m up.
  if (zhuozheng?.rockery.length) for (const [x, y, size, r] of zhuozhengHaitangBed(world)) {
    stones.push({ x, y, z: terrain.heightAt(x, y, 0) + 0.38, w: 0.75 * size, h: 1.1 * size, d: 0.6 * size, r, v: rockeryStart + Math.round(r * 3) % zhuozheng.rockery.length, shade: 0.95 });
  }

  // 狮子林 飞瀑 (szl_commons_05; ISSUES B219): the rocks the water falls over, in the rockery stones' shapes (shizilinVisit.ts
  // fallsStones gives where).
  if (zhuozheng?.rockery.length) {
    lionVisit?.fallsStones?.forEach(([x, y, base, w, h, d, r], k) => {
      stones.push({ x, y, z: terrain.heightAt(x, y, 0) + base, w, h, d, r, v: rockeryStart + (k * 3 + 1) % zhuozheng.rockery.length, shade: 0.84 + (k % 3) * 0.06 });
    });
  }

  // 拙政园 West Garden (zz_ylj_07, landmarks.md 拙政园 20; ISSUES B218): the hill 浮翠阁 stands on, two tiers of the garden's
  // rockery stones round its raised plinth, and the rocks 与谁同坐轩 sits on along its curved front.
  const westRocks = zhuozheng?.rockery.length ? zhuozhengWestRocks(world) : [];
  if (zhuozheng) {
    seed = 9127;
    for (const [x, y, tier, k] of westRocks) {
      const z = terrain.heightAt(x, y, 0), big = tier === 0 ? 1 : tier === 1 ? 0.8 : tier === 2 ? 0.62 : 0.55;
      if (onPath(x, y, 0.5 * big)) continue;
      // (The skirt stands up to the raised 轩's floor (0.89 m) and a lower ring outside it steps down to the lawn, so the 轩
      // reads as set on a rockery, not on the lawn: zz q20, B219; 第五轮 20, B221.)
      stones.push({ x, y, z: z - (tier >= 2 ? 0.3 : 0.12) + (tier === 1 ? 0.7 : 0), w: (1.2 + rnd() * 0.5) * big, h: (tier === 2 ? 1.95 : tier === 3 ? 1.25 : 1.05 + rnd() * 0.45) * big,
        d: (1.0 + rnd() * 0.4) * big, r: rnd() * Math.PI * 2, v: rockeryStart + k % zhuozheng.rockery.length, shade: 0.86 + rnd() * 0.12 });
    }
  }

  // Instanced by shape and by 160 m tile, so distant tiles can be culled.
  const rocks = new THREE.Group();
  rocks.name = 'garden-rocks';
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const limestone = new THREE.MeshLambertMaterial({ vertexColors: true });
  const bedding = zhuozheng?.ledge.length ? limestoneReliefMaterial() : limestone;
  const shapes = Array.from({ length: STONE_VARIANTS }, (_, v) => stoneShape(v));
  if (zhuozheng) shapes.push(...zhuozheng.bank, ...zhuozheng.rockery, ...zhuozheng.ledge);
  const tiles = new Map<string, Stone[]>();
  for (const st of stones) {
    const key = `${st.v}|${Math.floor(st.x / 160)},${Math.floor(st.y / 160)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key)!.push(st);
  }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [key, list] of tiles) {
    const variant = Number(key.split('|')[0]);
    const mesh = new THREE.InstancedMesh(shapes[variant], variant < STONE_VARIANTS ? rockMat : variant < ledgeStart ? limestone : bedding, list.length);
    if (variant >= STONE_VARIANTS) {
      mesh.name = variant < rockeryStart ? 'zhuozheng-bank-stone' : variant < ledgeStart ? 'zhuozheng-rockery' : 'zhuozheng-bank-ledge';
    }
    list.forEach((st, i) => {
      m.compose(pos.set(st.x, st.z, -st.y), q.setFromAxisAngle(up, st.r), sc.set(st.w, st.h, st.d));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setRGB(st.shade, st.shade, st.shade));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    rocks.add(mesh);
  }

  // ----- Suzhou Museum: the rock-slice landscape across the courtyard pond -----
  const museum = world.buildings.filter((b) => b.s === BuildingStyle.Museum);
  if (museum.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of museum) for (let i = 0; i < b.p.length; i += 2) {
      x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); y0 = Math.min(y0, b.p[i + 1]); y1 = Math.max(y1, b.p[i + 1]);
    }
    // The biggest pool inside the compound.
    let pond: number[] | null = null, area = 0;
    for (const w of world.water.polys) {
      const [cx, cy] = centroidOf(w.p);
      if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue;
      let a = 0;
      for (let i = 0, j = w.p.length - 2; i < w.p.length; j = i, i += 2) a += w.p[j] * w.p[i + 1] - w.p[i] * w.p[j + 1];
      if (Math.abs(a / 2) > area) { area = Math.abs(a / 2); pond = w.p; }
    }
    if (pond) group.add(rockSlices(pond, terrain));
  }
  console.info(`[landmarks] ${bankStones} pond-bank stones, ${stones.length - bankStones} stones in ${rk.length / ROCKERY_STRIDE} rockeries${museum.length ? ', museum rock-slice landscape' : ''}`);
  return { group, rocks };
}

/**
 * 片石假山: layers of flat grey stone slices cut to mountain silhouettes,
 * darker toward the front, in front of a long white wall along the pond's
 * north shore; and a small square pavilion with a glass roof on the west.
 */
function rockSlices(pond: number[], terrain: Terrain): THREE.Group {
  const g = new THREE.Group();
  let x0 = Infinity, x1 = -Infinity, yTop = -Infinity, yBot = Infinity;
  for (let i = 0; i < pond.length; i += 2) {
    x0 = Math.min(x0, pond[i]); x1 = Math.max(x1, pond[i]);
    yTop = Math.max(yTop, pond[i + 1]); yBot = Math.min(yBot, pond[i + 1]);
  }
  const width = x1 - x0;
  const back = yTop + 2.2;
  const z0 = terrain.heightAt((x0 + x1) / 2, back, 0);
  const shape = (w: number, h: number, seed: number) => {
    let s = seed;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts: THREE.Vector2[] = [new THREE.Vector2(-w / 2, 0)];
    const n = 9;
    for (let i = 1; i < n; i++) {
      const t = i / n, x = -w / 2 + w * t;
      // Two or three peaks, steep like brushwork mountains.
      const ridge = Math.sin(t * Math.PI) ** 0.7 * (0.55 + 0.45 * Math.abs(Math.sin(t * 7 + seed)));
      pts.push(new THREE.Vector2(x, h * ridge * (0.75 + rnd() * 0.25)));
    }
    pts.push(new THREE.Vector2(w / 2, 0));
    return new THREE.Shape(pts);
  };
  const layers = [
    { off: 0.0, color: '#8a8d90', scale: 1.0 },
    { off: 0.8, color: '#5f6266', scale: 0.8 },
    { off: 1.5, color: '#3a3d41', scale: 0.6 },
  ];
  const span = Math.max(8, width * 0.85);
  layers.forEach((L, li) => {
    const count = 3 + li;
    for (let k = 0; k < count; k++) {
      const w = (span / count) * (1.2 + (k % 2) * 0.3);
      const h = (2.6 + ((k * 37 + li * 11) % 7) * 0.35) * L.scale + 0.6;
      const geo = new THREE.ExtrudeGeometry(shape(w, h, 17 + k * 31 + li * 7), { depth: 0.22, bevelEnabled: false });
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: L.color }));
      const x = (x0 + x1) / 2 - span / 2 + ((k + 0.5) * span) / count + (li % 2 ? span / count / 3 : 0);
      mesh.position.set(x, z0, -(back - L.off));
      mesh.castShadow = true;
      g.add(mesh);
    }
  });
  // The white wall behind, with a dark coping.
  const wallLen = span + 6;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(wallLen, 4.6, 0.35), new THREE.MeshLambertMaterial({ color: '#f2f1ec' }));
  wall.position.set((x0 + x1) / 2, z0 + 2.3, -(back + 0.6));
  wall.castShadow = wall.receiveShadow = true;
  const cap = new THREE.Mesh(new THREE.BoxGeometry(wallLen + 0.2, 0.3, 0.6), new THREE.MeshLambertMaterial({ color: '#4a4e54' }));
  cap.position.set((x0 + x1) / 2, z0 + 4.7, -(back + 0.6));
  g.add(wall, cap);
  // A square pavilion at the west end of the pond: dark frame, glass pyramid.
  const px = x0 - 1.5, py = (yTop + yBot) / 2;
  if (!terrain.inWater(px, py)) {
    const frame = new THREE.MeshLambertMaterial({ color: '#4a4e54' });
    for (const [dx, dy] of [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3, 0.18), frame);
      col.position.set(px + dx, z0 + 1.5, -(py + dy));
      g.add(col);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.7, 1.6, 4, 1), new THREE.MeshLambertMaterial({ color: '#8fa2ab' }));
    roof.rotation.y = Math.PI / 4;
    roof.position.set(px, z0 + 3.8, -py);
    const eave = new THREE.Mesh(new THREE.BoxGeometry(4, 0.25, 4), frame);
    eave.position.set(px, z0 + 3.05, -py);
    g.add(roof, eave);
  }
  return g;
}
