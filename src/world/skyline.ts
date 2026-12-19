import * as THREE from 'three';
import { LAMPS, NIGHT, SKY_HORIZON, SKY_TOP, WINDOWS } from './night';
import { FOG, MIST, RAIN } from './weather';
import type { WorldData } from './types';
import { releaseAfterUpload } from './meshBuilder';
import { polarCell, splitMesh } from './splitMesh';
import { floatAttributes, gltfLoader } from './beisiModel';

// Beyond the old town: the towers of Suzhou Industrial Park round Jinji Lake (金鸡湖) with the Gate
// to the East (东方之门) and Suzhou IFS (苏州国际金融中心), Tiger Hill (虎丘) and its leaning pagoda
// to the north-west, and a band of high-rise estates all round, as the skyline seen from the streets.
// The Park is every building OpenStreetMap has there (public/data/skyline.json, scripts/fetch-skyline.mjs,
// ISSUES B73), at its real size and spacing; elsewhere the estates are generated, like the infill
// houses. All of it is far past the city fog, so it fades with its own, lighter haze.

/**
 * The lakeside east bank's towers by name (湖东, round 圆融时代广场; the user, 11-21; ISSUES B186): latitude, longitude,
 * height (m). CTBUH's architectural heights; the places from a tall-buildings directory (IFS's from Wikipedia). The
 * Park's own building nearest each (public/data/skyline.json has their footprints, mostly with a guessed height)
 * is drawn at this height, in glass. IFS itself is drawn by suzhouIfs.
 */
const EAST_BANK: [number, number, number, string][] = [
  [31.325675, 120.71144, 303.2, '环贸广场 Suzhou ICC'],
  [31.325292, 120.729543, 214.8, '现代传媒广场办公楼'],
  [31.325498, 120.713744, 207.6, '中海大厦'],
  [31.325701, 120.714777, 187.8, '太平金融大厦'],
];
/**
 * The New District's towers round 狮山路 (高新区; B186), which OpenStreetMap has no heights for: latitude, longitude,
 * height, half the side of its square plan (m). Drawn as plain glass towers where they stand; their shapes are not known.
 */
const NEW_DISTRICT: [number, number, number, number, string][] = [
  [31.294681, 120.554347, 232, 21, '新地中心'],
  [31.283693, 120.544148, 217, 20, '天都大厦北塔'],
  [31.298169, 120.552072, 212.5, 20, '龙湖狮山天街塔楼'],
  [31.293635, 120.555212, 210, 15, '新地中心A座'],
  [31.292909, 120.554728, 210, 15, '新地中心B座'],
  [31.297755, 120.565343, 198, 19, '高新国际商务广场'],
];

/** Seconds, for the Park's light show and searchlights after dark (set each frame, main.ts). */
export const SHOW_TIME = { value: 0 };
/**
 * 0–1, whether the Park's searchlights and coloured facade show are on (ISSUES B198, user 11-30「高楼的射灯过了12点也要关了」):
 * on through the evening, off at midnight over five game minutes, dark till the next evening. The towers' white
 * crowns and their windows stay as they are. Set each frame from the clock (main.ts) by `showOnAt`.
 */
export const SHOW_ON = { value: 1 };
export { SKY_HORIZON, SKY_TOP };
/** The show's on-ness at `minutes` past midnight: fading out from 00:00 to 00:05, off until noon. */
export function showOnAt(minutes: number): number {
  const m = ((minutes % 1440) + 1440) % 1440;
  return m < 5 ? 1 - m / 5 : m < 12 * 60 ? 0 : 1;
}

/**
 * 0–1, the lakeside media facade (东方之门 and 苏州中心's seven towers, linked since the 2019 lighting; ISSUES B260):
 * lit from dusk to 22:00 (金鸡湖景区's notices: 天黑到 22:00), fading out over five game minutes. Set each frame (main.ts).
 */
export const CBD_LIT = { value: 1 };
/** 0–1, the media show playing on it (the 19:30 and 20:30 shows of 2021), else the plain gold lines (2024 photo). */
export const CBD_SHOW = { value: 0 };
/** CBD_LIT and CBD_SHOW at `minutes` past midnight. */
export function cbdAt(minutes: number): [number, number] {
  const m = ((minutes % 1440) + 1440) % 1440;
  const lit = m < 12 * 60 ? 0 : m < 22 * 60 ? 1 : Math.max(0, 1 - (m - 22 * 60) / 5);
  const slot = (a: number) => THREE.MathUtils.clamp(Math.min(m - a, a + 15 - m), 0, 1);
  return [lit, Math.max(slot(19 * 60 + 30), slot(20 * 60 + 30))];
}

/** The Park's buildings (scripts/fetch-skyline.mjs): real local metres, x east, y north. */
export interface SkylineData {
  gate: [number, number];
  ifs: [number, number];
  ifsRing: number[];
  /** Each: kind, height, min height, seed, then the ring's x, y pairs (counter-clockwise). */
  b: number[][];
  /** The Blender towers (loadSkyModels), when read. */
  models?: SkyModel[] | null;
  /**
   * The ground under them (scripts/fetch-skyline-ground.mjs, ISSUES B260): main roads (width, then x, y pairs) and
   * water (金鸡湖, 独墅湖, the rivers and ponds: rings of x, y), in the same metres as `b`; when read.
   */
  ground?: { roads: number[][]; water: number[][] } | null;
}

/**
 * One building of the lakeside CBD modelled in Blender (scripts/blender/sip_towers.py -> public/models/sip-towers.glb;
 * ISSUES B260): its key (scripts/blender/sip_footprints.json), and its faces by material, in the Park's metres about the
 * Gate (three's axes: x east, y up, z south). A material is named「kind-day-night」: its facade kind, its day colour and
 * the colour it lights at night ('' for none).
 */
export interface SkyModel {
  key: string;
  top: number;
  parts: { kind: string; day: THREE.Color; night: THREE.Color | null; pos: Float32Array; nor: Float32Array; u: Float32Array }[];
}

/** The Park's buildings, or null when the file is missing (the generated estates stand in); with the Blender towers. */
export async function loadSkylineData(): Promise<SkylineData | null> {
  try {
    const [res, models, ground] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}data/skyline.json`),
      loadSkyModels(),
      fetch(`${import.meta.env.BASE_URL}data/skyline-ground.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (!res.ok) return null;
    const data = (await res.json()) as SkylineData;
    data.models = models;
    data.ground = ground;
    return data;
  } catch {
    return null;
  }
}

/** The lakeside towers' Blender models (?sip=old, or the file missing: none, and the Gate and the boxes are drawn as before). */
async function loadSkyModels(): Promise<SkyModel[] | null> {
  if (new URLSearchParams(location.search).get('sip') === 'old') return null;
  try {
    const gltf = await gltfLoader().loadAsync(`${import.meta.env.BASE_URL}models/sip-towers.glb`);
    gltf.scene.updateMatrixWorld(true);
    const out = new Map<string, SkyModel>();
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // (A mesh with several materials comes in as a group of meshes under the object's node.)
      const key = (m.parent && m.parent !== gltf.scene ? m.parent.name : m.name).replace(/_\d+$/, '');
      const g = floatAttributes(m.geometry.index ? m.geometry.toNonIndexed() : m.geometry);
      g.computeVertexNormals();
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
      nm.getNormalMatrix(m.matrixWorld);
      const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3), u = new Float32Array(p.count);
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld).toArray(pos, k * 3);
        v.fromBufferAttribute(n, k).applyNormalMatrix(nm).toArray(nor, k * 3);
        u[k] = t ? t.getX(k) : 0;
      }
      const [kind, day, night] = ((m.material as THREE.Material).name || 'plain-888888-').split('-');
      let model = out.get(key);
      if (!model) out.set(key, (model = { key, top: 0, parts: [] }));
      for (let k = 1; k < pos.length; k += 3) model.top = Math.max(model.top, pos[k]);
      model.parts.push({ kind, day: new THREE.Color(`#${day}`), night: night ? new THREE.Color(`#${night}`) : null, pos, nor, u });
      m.geometry.dispose();
    });
    return [...out.values()];
  } catch (e) {
    console.warn('the lakeside towers\' models not loaded, drawing the old Gate and boxes', e);
    return null;
  }
}

/**
 * Local metres (x east, y north) of a lat/lon, projected as scripts/build-world.mjs
 * does. On a shrunken map the surroundings shrink with it.
 */
function projector(world: WorldData): (lat: number, lon: number) => [number, number] {
  const { lat: lat0, lon: lon0 } = world.meta.origin;
  const phi = (lat0 * Math.PI) / 180;
  const k = world.meta.scale ?? 1;
  const mLat = (111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi)) * k;
  const mLon = (111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi)) * k;
  return (lat, lon) => [(lon - lon0) * mLon, (lat - lat0) * mLat];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lakes (centre lat, lon and half extents in degrees) where no generated tower stands. */
const LAKES = [
  { lat: 31.305, lon: 120.695, dLat: 0.02, dLon: 0.017 }, // 金鸡湖
  { lat: 31.268, lon: 120.737, dLat: 0.012, dLon: 0.012 }, // 独墅湖
];

/** Facades the shader draws (skyline.json's kinds, then the skyline's own). */
const enum Kind {
  Glass = 0,
  Stone = 1,
  Flats = 2,
  Low = 3,
  Gate = 4,
  Plain = 5,
  /** 苏州中心's glass, lit along its floors at night (B260). */
  Lines = 6,
}

/** Base colours per facade, picked by each building's seed: the Park's blue-grey and silver glass, beige stone, pale flats. */
const PALETTES: Record<number, THREE.Color[]> = {
  [Kind.Glass]: ['#8ea3b3', '#7d93a4', '#9fb1be', '#6f8597', '#a7b6c0', '#88a0ad', '#b0bcc4', '#7b8f9c'].map((c) => new THREE.Color(c)),
  [Kind.Stone]: ['#d6cbb8', '#cfc6b6', '#e0d8c8', '#c8bfae'].map((c) => new THREE.Color(c)),
  // (Twelve percent darker than first drawn: a sunlit row of them 400 m down 干将东路 read as a white wall; ISSUES B98.)
  [Kind.Flats]: ['#ece7dc', '#e4dccd', '#f0ece4', '#ddd6ca', '#e6ddd0', '#d9d4cc', '#e8e0d2', '#d8c9b4', '#cfc8bd'].map((c) => new THREE.Color(c).multiplyScalar(0.88)),
  [Kind.Low]: ['#d8d4cc', '#cfcac2', '#c9c6c0', '#e0dcd4'].map((c) => new THREE.Color(c)),
};

/** Collects the skyline into one mesh: position, normal, colour, distance along the wall (u) and facade kind with the building's top. */
class SkyBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly wall: number[] = [];
  /** Per vertex: how far along its own face (m) and that face's width, for lights along a tower's corners. */
  readonly side: number[] = [];
  readonly info: number[] = [];
  readonly index: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  vertex(x: number, y: number, z: number, n: THREE.Vector3, c: THREE.Color, u: number, kind: number, top: number, along = 0, width = 0): number {
    this.pos.push(x, y, z);
    this.side.push(along, width);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.wall.push(u);
    this.info.push(kind, top);
    return this.count - 1;
  }

  /** A quad a b c d (scene coordinates), wound to face `n`, with u at each corner. */
  quad(a: number[], b: number[], c: number[], d: number[], n: THREE.Vector3, color: THREE.Color, us: number[], kind: number, top: number): void {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const i = [a, b, c, d].map((p, k) => this.vertex(p[0], p[1], p[2], n, color, us[k], kind, top, us[k] - us[0], us[1] - us[0]));
    if (ab.cross(ac).dot(n) >= 0) this.index.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    else this.index.push(i[0], i[2], i[1], i[0], i[3], i[2]);
  }

  /** A triangle a b c (scene coordinates), wound to face `n`. */
  tri(a: number[], b: number[], c: number[], n: THREE.Vector3, color: THREE.Color, kind: number, top: number): void {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const i = [a, b, c].map((p) => this.vertex(p[0], p[1], p[2], n, color, 0, kind, top));
    if (ab.cross(ac).dot(n) >= 0) this.index.push(i[0], i[1], i[2]);
    else this.index.push(i[0], i[2], i[1]);
  }

  /** A flat roof over a counter-clockwise ring (map x, y) at height h. */
  roof(ring: [number, number][], h: number, color: THREE.Color, kind: number, top: number): void {
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), []);
    const up = new THREE.Vector3(0, 1, 0);
    const base = this.count;
    for (const [x, y] of ring) this.vertex(x, h, -y, up, color, 0, kind, top);
    // Counter-clockwise in map x, y is clockwise seen from above in scene x, −z: flip.
    for (const [a, b, c] of tris) this.index.push(base + a, base + c, base + b);
  }

  /**
   * A prism over a ring (map x, y) from h0 to h1, walls and roof; `shrink` scales the top ring
   * about the centroid (a tapering tower).
   */
  prism(ring: [number, number][], h0: number, h1: number, color: THREE.Color, kind: number, top: number, shrink = 1, u0 = 0, capped = true): void {
    if (THREE.ShapeUtils.isClockWise(ring.map(([x, y]) => new THREE.Vector2(x, y)))) ring = [...ring].reverse();
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const upper = ring.map(([x, y]) => [cx + (x - cx) * shrink, cy + (y - cy) * shrink] as [number, number]);
    let u = u0;
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const [ax, ay] = ring[i], [bx, by] = ring[j], [tx, ty] = upper[i], [sx, sy] = upper[j];
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.05) continue;
      // Outward for a counter-clockwise ring: (dy, −dx) in map axes, (dy, 0, dx) in the scene's.
      const n = new THREE.Vector3((by - ay) / len, 0, (bx - ax) / len);
      if (shrink !== 1) n.y = (1 - shrink) * Math.hypot(ax - cx, ay - cy) / (h1 - h0);
      n.normalize();
      this.quad([ax, h0, -ay], [bx, h0, -by], [sx, h1, -sy], [tx, h1, -ty], n, color, [u, u + len, u + len, u], kind, top);
      u += len;
    }
    if (capped) this.roof(upper, h1, color, kind, top);
  }

  /** A painted geometry (Tiger Hill) as plain faces. */
  geometry(g: THREE.BufferGeometry): void {
    const geometry = g.index ? g.toNonIndexed() : g;
    geometry.computeVertexNormals();
    const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal'), c = geometry.getAttribute('color');
    const v = new THREE.Vector3(), col = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      this.index.push(this.vertex(p.getX(i), p.getY(i), p.getZ(i), v.fromBufferAttribute(n, i), col.fromBufferAttribute(c, i), 0, Kind.Plain, 0));
    }
  }

  /** Moves the vertices from `from` on (a piece built in its own frame). */
  transform(from: number, m: THREE.Matrix4): void {
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = from; i < this.count; i++) {
      v.fromArray(this.pos, i * 3).applyMatrix4(m).toArray(this.pos, i * 3);
      v.fromArray(this.nor, i * 3).applyMatrix3(nm).normalize().toArray(this.nor, i * 3);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aWall', new THREE.Float32BufferAttribute(this.wall, 1));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 2));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(this.side, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    g.computeBoundingSphere();
    // With the outskirts these are some 900,000 vertices; the GPU keeps them.
    return releaseAfterUpload(g);
  }
}

/**
 * The facades, drawn in the shader so they cost no geometry: curtain walls with mullions and
 * spandrels mirroring the sky, stone offices and flats with rows of windows, ribbon windows on the
 * low blocks. Each pattern fades to its average colour where its cells shrink under a couple of
 * pixels, so the distant towers don't shimmer. Then the distance haze, thicker near the ground
 * so the bases melt into the fogged plain.
 */
function skylineMaterial(haze: THREE.Color): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHaze = { value: haze };
    shader.uniforms.uSkyRef = { value: new THREE.Color('#c4d2dd') };
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uWindows = WINDOWS;
    shader.uniforms.uShowTime = SHOW_TIME;
    shader.uniforms.uShowOn = SHOW_ON;
    shader.uniforms.uFogW = FOG;
    shader.uniforms.uRainW = RAIN;
    shader.uniforms.uMistW = MIST;
    shader.uniforms.uLamps = LAMPS;
    shader.uniforms.uLed = { value: LED_COLORS };
    shader.uniforms.uLedCbd = { value: LED_CBD };
    shader.uniforms.uCbdLit = CBD_LIT;
    shader.uniforms.uCbdShow = CBD_SHOW;
    shader.uniforms.uGateText = { value: gateTextTexture(1) };
    shader.uniforms.uGateGlow = { value: gateTextTexture(9) };
    shader.uniforms.uGateAt = GATE_AT;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aWall;
        attribute vec2 aInfo;
        attribute vec2 aSide;
        varying vec2 vSide;
        varying vec3 vSkyWorld;
        varying vec3 vSkyN;
        varying vec2 vFacade;
        varying vec2 vInfo;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSkyWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vSkyN = normalize(mat3(modelMatrix) * objectNormal);
        vFacade = vec2(aWall, transformed.y);
        vInfo = aInfo;
        vSide = aSide;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uHaze;
                uniform vec3 uSkyRef;
        uniform float uNight;
        uniform float uWindows;
        uniform float uShowTime;
        uniform float uShowOn;
        uniform float uFogW;
        uniform float uRainW;
        uniform float uMistW;
        uniform float uLamps;
        uniform vec3 uLed[${LED_SLOTS}];
        uniform float uLedCbd[${LED_SLOTS}];
        uniform float uCbdLit;
        uniform float uCbdShow;
        uniform sampler2D uGateText;
        uniform sampler2D uGateGlow;
        uniform vec2 uGateAt;
        varying vec3 vSkyWorld;
        varying vec3 vSkyN;
        varying vec2 vFacade;
        varying vec2 vInfo;
        varying vec2 vSide;
        // 1 over the middle 'on' share of each period, antialiased; its average where the period
        // is under a few pixels (fw: metres per pixel).
        float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
        float pulse(float x, float period, float on, float fw);
        // The words down the two legs (GATE_WORDS, ISSUES B260): pairs like a couplet, the first down the right leg, the
        // second down the left; each pair GATE_PAIR_S seconds. Four characters, 38 m each, from 93 m up to 245 m (high
        // enough that the towers in front do not hide the last one), 44 m wide centred 63 m out.
        // As the 2016 photo across the lake (Commons「2016年11月12日的东方之门夜景」) shows them: coarse, drawn in short
        // horizontal dashes of LED, two strips to a floor (about fifteen rows to a character, a dash every 2.2 m), pale
        // ice-blue, soft, with a faint glow round the strokes; the face about them nearly black (12-15, the user: too sharp).
        // Each pair: the characters light one by one from the top, a soft brightening runs down them while they stand,
        // then they break up dash by dash and the face goes dark before the next.
        vec3 gateWords(vec2 f, vec2 fw) {
          float side = f.x < 0.0 ? 1.0 : 0.0;
          float lx = abs(f.x) - 41.0;
          float ly = 245.0 - f.y;
          if (lx < -6.0 || lx > 50.0 || ly < -6.0 || ly > 158.0) return vec3(0.0);
          float pair = mod(floor(uShowTime / ${GATE_PAIR_S.toFixed(1)}), ${(GATE_WORDS.length / 2).toFixed(1)});
          float t = mod(uShowTime, ${GATE_PAIR_S.toFixed(1)});
          float ch = clamp(floor(ly / 38.0), 0.0, 3.0);
          float on = t - 0.2 - ch * 0.55 - side * 0.25;
          if (on < 0.0) return vec3(0.0);
          float fade = smoothstep(0.0, 0.5, on);
          // The canvas: one cell per character, mirrored on the left leg so both read from the west.
          float u0 = (pair * 2.0 + side) / ${GATE_WORDS.length.toFixed(1)}, du = 1.0 / ${GATE_WORDS.length.toFixed(1)};
          float gx = clamp(lx / 44.0, 0.0, 1.0), gy = clamp(ly / 152.0, 0.0, 1.0);
          if (f.x < 0.0) gx = 1.0 - gx;
          // Glow: the blurred copy, where the eye is (no dashes in it).
          float halo = texture2D(uGateGlow, vec2(u0 + gx * du, gy)).r
            * smoothstep(-6.0, 0.0, lx) * smoothstep(50.0, 44.0, lx) * smoothstep(-6.0, 0.0, ly) * smoothstep(158.0, 152.0, ly);
          // Dashes: the stroke read in each 2.2 m by 2.5 m cell (two strips a floor), a bar 1.25 m deep and 1.8 m long.
          vec2 cellI = vec2(floor(lx / 2.2), floor(ly / 2.5));
          vec2 cc = (cellI + 0.5) * vec2(2.2, 2.5);
          vec3 c = vec3(0.0);
          if (lx >= 0.0 && lx < 44.0 && ly >= 0.0 && ly < 152.0) {
            // The brightest of four points across the cell: a thin stroke anywhere in it lights the dash, without the
            // strokes of a busy character running together.
            for (int i = 0; i < 4; i++) {
              vec2 o = vec2(float(i - (i / 2) * 2) - 0.5, float(i / 2) - 0.5) * vec2(0.9, 1.0);
              float cx = (cc.x + o.x) / 44.0;
              if (f.x < 0.0) cx = 1.0 - cx;
              c = max(c, texture2D(uGateText, vec2(u0 + cx * du, (cc.y + o.y) / 152.0)).rgb);
            }
          }
          float bar = pulse(ly + 1.25, 2.5, 0.5, fw.y) * pulse(lx + 1.1, 2.2, 0.82, fw.x);
          float gone = step(hash1(cellI.x * 13.1 + cellI.y * 71.7 + pair * 3.3), (t - ${(GATE_PAIR_S - 3.2).toFixed(1)}) / 2.2);
          // (Each dash a little off its neighbours' brightness, as LED strips are.)
          bar *= 0.55 + 0.45 * hash1(cellI.x * 3.7 + cellI.y * 19.1 + side * 7.0);
          float run = 1.0 + 0.35 * exp(-pow((ly / 38.0 - (t - 3.0) * 0.9) * 1.6, 2.0)) * step(3.0, t);
          float lum = smoothstep(0.3, 0.6, max(c.r, max(c.g, c.b)));
          c = c / max(max(c.r, max(c.g, c.b)), 1e-3) * lum;
          // Pale ice-blue for the white; the heart stays red.
          vec3 tint = mix(vec3(0.32, 0.52, 1.0) * lum, c, step(0.25, c.r - c.b));
          vec3 glowCol = vec3(0.2, 0.36, 1.0);
          return (tint * bar * 1.3 + glowCol * halo * halo * 1.1) * fade * run * (1.0 - gone * 0.92) * (1.0 - smoothstep(${(GATE_PAIR_S - 1.2).toFixed(1)}, ${(GATE_PAIR_S - 0.8).toFixed(1)}, t));
        }
        // 苏州中心's floor lines in show time (Commons「苏州金鸡湖西」): deep blue, slow ripples of cyan and white
        // running across like water, a warm band drifting through.
        vec3 waterPic(vec2 f) {
          float r = sin(f.y * 0.055 + 2.2 * sin(f.x * 0.045 + uShowTime * 0.5) - uShowTime * 1.1);
          vec3 col = mix(vec3(0.03, 0.13, 0.5), vec3(0.55, 0.88, 1.0), smoothstep(0.7, 1.0, r));
          float warm = smoothstep(0.85, 1.0, sin(f.y * 0.012 - uShowTime * 0.25 + f.x * 0.01));
          return mix(col, vec3(1.0, 0.45, 0.35), warm * 0.8);
        }
        // 东方之门 after dark (ISSUES B260): an LED line up every mullion (1.2 m; alighting 2021: RGBW line lights
        // forming a pixel screen). Till 12-15 evening five pictures took turns (gold streams, water, sunset, stars,
        // words); the user found it too busy: now only the words, moving, on a dark face.
        vec3 gatePic(vec2 f, vec2 fw) {
          float ln = pulse(f.x, 1.2, 0.14, fw.x) * step(1.5, f.y);
          // The face between the words nearly black (2016 photo): a faint trace of the line lights, a few stray dashes.
          vec2 cell = floor(f / vec2(2.2, 2.5));
          float stray = step(0.98, hash1(cell.x * 17.3 + cell.y * 5.1)) * pulse(f.y + 1.25, 2.5, 0.5, fw.y) * pulse(f.x + 1.1, 2.2, 0.82, fw.x);
          return vec3(0.004, 0.007, 0.018) * (ln * 2.0 + 0.3) + vec3(0.08, 0.15, 0.42) * stray * 0.3 + gateWords(f, fw);
        }
        float pulse(float x, float period, float on, float fw) {
          float d = abs(fract(x / period) - 0.5) * period;
          float half_ = on * period * 0.5;
          float cov = 1.0 - smoothstep(half_ - fw, half_ + fw, d);
          return mix(cov, on, smoothstep(period * 0.2, period * 0.5, fw));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float kind = floor(vInfo.x + 0.5);
        float top = vInfo.y;
        float onWall = 1.0 - step(0.6, abs(vSkyN.y));
        vec2 fw = fwidth(vFacade) + 1e-4;
        float mirror = 0.0;
        vec3 darkGlass = vec3(0.17, 0.22, 0.27);
        // After dark, which window (bay and floor) is lit (art-style「昼夜」: the towers' windows lit as the town's).
        vec2 cell = vec2(0.0);
        float pane = 0.0;
        // The Park's ground (ISSUES B260; top -1 a road, -2 water): water mirrors the sky.
        bool parkRoad = kind > 4.5 && kind < 5.5 && top < -0.5 && top > -1.5;
        bool parkWater = kind > 4.5 && kind < 5.5 && top < -1.5;
        if (parkWater) {
          mirror = 0.6;
          diffuseColor.rgb *= 1.0 - 0.6 * uNight;
        } else if (parkRoad) {
          diffuseColor.rgb *= 1.0 - 0.6 * uNight;
        } else if (onWall < 0.5) {
          diffuseColor.rgb *= kind < 4.5 ? 0.72 : 1.0;
        } else if (kind < 0.5 || (kind > 3.5 && kind < 4.5) || (kind > 5.5 && kind < 6.5)) {
          // Curtain walls: mullions (lighter) and spandrels at every floor (darker); the Gate's finer and brighter.
          bool gate = kind > 3.5 && kind < 4.5;
          float mull = pulse(vFacade.x, gate ? 1.2 : 1.5, gate ? 0.16 : 0.1, fw.x);
          float span = pulse(vFacade.y + 1.0, gate ? 4.0 : 4.2, gate ? 0.12 : 0.24, fw.y);
          diffuseColor.rgb *= 1.0 - 0.22 * span;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.91), mull * (gate ? 0.55 : 0.35));
          mirror = gate ? 0.18 : 0.3;
          // (A window a bay between mullions; till B260 4.5 m blocks, a chequerboard from the old town.)
          cell = floor(vec2(vFacade.x / (gate ? 1.2 : 1.5), (vFacade.y + 1.0) / 4.2));
          pane = (1.0 - mull) * (1.0 - span) * step(4.0, vFacade.y) * step(vFacade.y, top - 3.0);
        } else if (kind < 1.5) {
          // Stone offices: punched windows, 4 m floors.
          float win = pulse(vFacade.x, 3.0, 0.5, fw.x) * pulse(vFacade.y - 1.2, 4.0, 0.55, fw.y) * step(4.5, vFacade.y) * step(vFacade.y, top - 3.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, darkGlass, win * 0.8);
          mirror = 0.15 * win;
          cell = floor(vec2(vFacade.x / 3.0, (vFacade.y - 1.2) / 4.0));
          pane = win;
        } else if (kind < 2.5) {
          // Flats: a window and a balcony slab to each 3 m storey; plain ground floor and parapet.
          float rows = step(3.5, vFacade.y) * step(vFacade.y, top - 2.0);
          float win = pulse(vFacade.x, 3.6, 0.55, fw.x) * pulse(vFacade.y - 1.2, 3.0, 0.48, fw.y) * rows;
          float slab = pulse(vFacade.y - 0.2, 3.0, 0.14, fw.y) * rows;
          diffuseColor.rgb *= 1.0 - 0.2 * slab;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.35, 0.4), win * 0.85);
          mirror = 0.12 * win;
          cell = floor(vec2(vFacade.x / 3.6, (vFacade.y - 1.2) / 3.0));
          pane = win;
        } else if (kind < 3.5) {
          // Low blocks: ribbon windows.
          float win = pulse(vFacade.y - 1.6, 4.5, 0.38, fw.y) * step(vFacade.y, top - 1.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.35, 0.4), win * 0.7);
          mirror = 0.1 * win;
          cell = floor(vec2(vFacade.x / 6.0, (vFacade.y - 1.6) / 4.5));
          pane = win;
        }
        // (12-15) The walls themselves by night as dark as the photos show them (湖东 from the lake, 狮山 from the air, the
        // 2016 and 2024 lakeside): seen from the old town only their windows and lights; till then the walls kept most of
        // their day grey and every far estate read as a pale block under the haze.
        if (kind < 3.5 || (kind > 4.5 && kind < 5.5 && onWall > 0.5)) diffuseColor.rgb *= 1.0 - (kind < 0.5 ? 0.7 : 0.55) * uNight * (onWall > 0.5 ? 1.0 : 0.7);
        float litHash = fract(sin(dot(vec3(cell, top), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        // (The glass towers' offices mostly dark of an evening, a window here and there: the night photos of the lakeside,
        // 2016 and 2024; till B260 half their 4.5 m bays lit and the whole CBD read as a chequerboard.)
        // (The Gate's own face is its screen: a lit office there would be a hole in the picture.)
        // (12-15, the same photos: offices one window in eight or so at 21:00, stone offices a few more; homes about a
        // third, nearly all warm. Till then the flats every window the town's share, 60%, a white carpet from the moat.)
        float glassy = (kind > 3.5 && kind < 4.5) ? 0.0 : (kind > 5.5 && kind < 6.5) ? 0.18 : kind < 0.5 ? 0.2 : kind < 1.5 ? 0.4 : kind < 2.5 ? 0.6 : 0.5;
        // (step(litHash, 0) is not always 0: the hash comes out exactly 0 for some cells at this precision.)
        float lit = pane * onWall * step(litHash, uWindows * glassy) * step(0.01, glassy) * uNight;
        vec3 lamp = fract(litHash * 7.13) < (kind > 1.5 ? 0.85 : 0.55) || (kind > 5.5 && kind < 6.5) ? vec3(1.0, 0.8, 0.52) : vec3(0.85, 0.92, 1.0);
        // The lakeside towers' light show after dark (金鸡湖: the Gate to the East, IFS and the glass towers over
        // 110 m; ISSUES B175): bands of colour climbing each tower, the colour drifting slowly, each tower on its
        // own step; a pale line along its crown. Through the evening, off with the windows in the small hours.
        float show = 0.0;
        vec3 showColor = vec3(0.0);
        // The Blender towers' own lights (ISSUES B260): lines, crowns and lit faces where the photos show them, in
        // their own colour, on with the evening and the town's windows; by day the metal or glass they are.
        vec3 led = vec3(0.0);
        float dusk = uNight * smoothstep(0.1, 0.35, uWindows);
        if (kind > ${(LED_KIND - 0.5).toFixed(1)}) {
          int slot = int(kind - ${LED_KIND.toFixed(1)} + 0.5);
          float cbd = 0.0;
          for (int i = 0; i < ${LED_SLOTS}; i++) if (i == slot) { led = uLed[i]; cbd = uLedCbd[i]; }
          // (uLedCbd: 0 a tower's own light, on with the show; 1 the Gate's and 苏州中心's, on with them; 2 floodlit,
          // as Global 188's crowns: lamps shining up the whole face, not lines on it.)
          float flood = step(1.5, cbd);
          cbd = step(0.5, cbd) * (1.0 - flood);
          led *= dusk * mix(uShowOn, uCbdLit, cbd);
          if (flood > 0.5) {
            // Global 188's stepped crowns (2024 photo from the west): each tier glowing gold all over, warm and even, a
            // faint grain of mullions in it; the roofs of the steps as bright; the spire a pale glow. Till 12-15 fine
            // upright lines on a dark crown: a dull tan pyramid from the old town.
            // Lamps at the foot of each step shine up its face: brightest at the bottom of each tier (the tiers begin at
            // 76%, 80.5% and 84.5% of the height, sip_towers.py global188), so the steps read apart; the spire above 87%.
            float fh = vFacade.y / top;
            float tierBase = fh < 0.805 ? 0.76 : fh < 0.845 ? 0.805 : 0.845;
            float up = exp(-max(fh - tierBase, 0.0) * top / 5.0);
            float face = fh > 0.87 ? 0.35 : (0.15 + 1.25 * up) * (onWall > 0.5 ? 0.85 + 0.3 * pulse(vFacade.x, 1.5, 0.3, fw.x) : 1.1);
            // A row of lamps along the foot of each step, the bright points the photo shows; the stone itself dark
            // behind the light (else the tan of it washes the gold out to beige).
            float lamps = pulse(vFacade.x, 3.0, 0.25, fw.x) * pulse(fh * top - tierBase * top - 1.5, 1000.0, 0.003, fw.y);
            diffuseColor.rgb *= 1.0 - 0.8 * dusk * uShowOn;
            led *= face * 0.62 + lamps * 1.6 * step(fh, 0.87);
          } else if (onWall > 0.5) {
            // Not a flat glow: the Gate's arch lit in horizontal ribs (金鸡湖西 photo), the crowns in fine upright lines
            // brightest at the top as floodlit (Global 188 in the 2024 photo).
            float rib = pulse(vFacade.y, 3.0, 0.3, fw.y);
            float stripes = pulse(vFacade.x, 1.5, 0.3, fw.x);
            float grad = 0.35 + 0.65 * smoothstep(top - 45.0, top, vFacade.y);
            led *= cbd > 0.5 ? rib * 2.4 : stripes * grad * 1.8;
            // (Thin bright lines held to just over white, 12-15: brighter, the bloom printed copies of them beside the
            // crowns, threads into the sky; see 苏州中心's lines below.)
            led = min(led, vec3(1.15));
          } else if (cbd > 0.5 && vSkyN.y > 0.6) {
            // 未来之翼's roof (Suzhoucenteratnight photo): a lattice of white-lavender points over the waves.
            led *= pulse(vSkyWorld.x, 3.0, 0.22, fwidth(vSkyWorld.x) + 1e-4) * pulse(vSkyWorld.z, 3.0, 0.22, fwidth(vSkyWorld.z) + 1e-4) * 9.0;
          } else {
            led *= 0.55;
          }
        } else if (kind > 3.5 && kind < 4.5 && onWall > 0.5) {
          // 东方之门 after dark (ISSUES B260): the face a pixel screen showing words (gatePic). The glass itself goes
          // near black when the screen is on, as in the 2016 photo; the narrow ends of the slab only glow faintly.
          diffuseColor.rgb *= 1.0 - 0.75 * dusk * uCbdLit;
          led = gatePic(vFacade, fw) * dusk * uCbdLit * (abs(vSkyN.x) > 0.5 ? 1.0 : 0.4);
        } else if (kind > 5.5 && kind < 6.5 && onWall > 0.5) {
          // 苏州中心's towers after dark, as the photos show them (12-15; Commons「苏州金鸡湖西」from the lake and
          // 「Suzhoucenteratnight」from the south square): the glass dark, a thin blue-white line of light along every
          // other floor slab (8.4 m; the lake photo), brightest where the face turns away round its rounded corners (the lines bunch up there), a
          // brighter ring along the top, warm office windows here and there between. In show time the show's colours.
          diffuseColor.rgb *= 1.0 - 0.8 * dusk * uCbdLit;
          mirror *= 1.0 - 0.85 * dusk * uCbdLit;
          float slab = pulse(vFacade.y + 1.0, 8.4, 0.045, fw.y) * step(4.0, vFacade.y);
          float ring = pulse(vFacade.y - (top - 1.5), 1000.0, 0.0018, fw.y);
          vec3 toEye = normalize(cameraPosition - vSkyWorld);
          float graze = 1.0 - abs(dot(normalize(vSkyN), toEye));
          // (Held to just over white since 12-15: up to five times white, the thin lines came through the bloom, whose eight
          // taps 7 and 15 px out print a bright thin line again as copies beside it, as threads of light out past
          // the towers into the sky and blue noise on their faces; blind review. Checked by shooting with the bloom off.)
          float lines = min(slab * (0.55 + 1.6 * graze * graze) * 2.6 + ring * 3.0, 1.15);
          led = mix(vec3(0.5, 0.7, 1.0), waterPic(vFacade), uCbdShow) * lines * dusk * uCbdLit;
        } else if (uNight > 0.01 && onWall > 0.5 && top > 110.0 && (kind < 0.5 || (kind > 3.5 && kind < 4.5))) {
          float seed = fract(sin(top * 12.9898) * 43758.5453);
          float evening = uNight * smoothstep(0.15, 0.45, uWindows);
          // Round the Gate (湖西, within 1.5 km): the night photos of 2016 and 2024 show the towers dark but for their
          // windows and a thin pale crown, only the Gate and 苏州中心 playing the show (B260). Elsewhere (湖东 with IFS
          // and ICC, which join the lakeside show; the New District) the bands of colour as the user asked (B175, B186).
          if (length(vSkyWorld.xz - uGateAt) < 1500.0) {
            float crown = pulse(vFacade.y - (top - 2.2), 1000.0, 0.0012, fw.y);
            showColor = vec3(1.0, 0.96, 0.9);
            show = crown * evening * 0.8 * step(0.5, seed);
          } else {
            // Elsewhere (湖东, the New District round 狮山路), as their night photos show them (12-15; the lake from 湖西 in
            // 2017 and after IFS was finished, 狮山 from the air and from 狮子山): no colours climbing the towers (B175,
            // B186 drew bands of colour all evening; nothing like them in any photo). Each tower one of what the photos
            // show, by its seed: white lines up its corners; thin blue-white lines along every other floor over the whole
            // face; only its crown lit; or dark with a small coloured sign near the top. The tallest (IFS, over 400 m) a
            // white lattice over its face. Lines off at midnight with the show; crowns and signs dim and stay.
            float style = fract(seed * 7.31);
            float fs = fwidth(vSide.x) + 1e-4;
            float edge = vSide.y > 1.0 ? min(vSide.x, vSide.y - vSide.x) : 1e4;
            float corner = 1.0 - smoothstep(1.0 - fs, 1.0 + fs, edge);
            float crown = pulse(vFacade.y - (top - 2.2), 1000.0, 0.0014, fw.y);
            vec3 white = vec3(0.92, 0.96, 1.0), cool = vec3(0.55, 0.72, 1.0);
            vec3 lines = vec3(0.0);
            vec3 stays = crown * (style < 0.85 ? white : vec3(0.0));
            if (top > 400.0) {
              float a = pulse(vSide.x + vFacade.y * 0.55, 7.0, 0.1, fs + fw.y * 0.55);
              float b = pulse(vSide.x - vFacade.y * 0.55, 7.0, 0.1, fs + fw.y * 0.55);
              lines = white * (max(a, b) * 1.1 + corner * 1.5);
              stays = white * crown * 2.0;
            } else if (style < 0.35) {
              lines = white * corner * 1.6 * step(4.0, vFacade.y);
            } else if (style < 0.6) {
              float slab = pulse(vFacade.y + 1.0, 8.4, 0.05, fw.y) * step(4.0, vFacade.y);
              lines = cool * slab * 1.4;
            } else if (style < 0.85) {
              stays = (fract(seed * 3.7) < 0.5 ? white : cool) * smoothstep(top - 7.0, top - 5.5, vFacade.y) * 0.9;
            } else {
              float mid = abs(vSide.x / max(vSide.y, 1.0) - 0.5);
              float logo = step(mid, 0.16) * step(top - 12.0, vFacade.y) * step(vFacade.y, top - 5.0) * step(0.5, fract(vSide.y * 0.37 + seed));
              stays = (fract(seed * 5.3) < 0.5 ? vec3(1.0, 0.25, 0.35) : vec3(0.3, 0.5, 1.0)) * logo * 1.2;
            }
            showColor = lines * uShowOn + stays * (0.55 + 0.45 * uShowOn);
            show = evening;
          }
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 toEye = normalize(cameraPosition - vSkyWorld);
        // Glass mirrors the sky, more so seen at a slant.
        float fres = pow(1.0 - max(dot(normalize(vSkyN), toEye), 0.0), 2.0);
        // (At night there is no bright sky in it.)
        outgoingLight = mix(outgoingLight, uSkyRef * (1.0 - 0.9 * uNight), mirror * (0.45 + 0.55 * fres));
        outgoingLight += lamp * lit * 0.75;
        outgoingLight += showColor * show * 0.9;
        outgoingLight += led;
        float skyDist = length(vSkyWorld - cameraPosition);
        // Distance haze, thickened near the ground so the bases melt into the fogged plain.
        // (Two tenths of the towers' own colour kept at 5–8 km, so they stand off the sky; ISSUES B95.)
        float skyHaze = max(1.0 - exp(-skyDist / 5500.0), 0.75 * (1.0 - smoothstep(0.0, 90.0, vSkyWorld.y)) * smoothstep(1500.0, 3500.0, skyDist));
        // Rain and fog hide the far towers (world/weather.ts).
        // The morning mist hides the towers as it does the far streets (ISSUES B86).
        // (The Gate keeps more of its own colour through the distance haze, so the landmark stands out of its cluster; B178.)
        // (Halved till 12-15, then the Gate stood out darker and flatter than the nearer towers, a cut-out; a little less
        // now, enough to stand out of the haze, not against it; blind review; the user kept it, 12-16.)
        if (kind > 3.5 && kind < 4.5) skyHaze *= 0.85;
        skyHaze = max(skyHaze, max(max(uFogW, uRainW * 0.75), min(1.0, uMistW * 1.4)));
        // (Far out the real look's air takes them on to the sky's own colour: grade.ts hazeAt.)
        outgoingLight = mix(outgoingLight, uHaze, skyHaze);
        // The Park's roads after dark: the warm light of their street lamps on the asphalt (the lamps' heads are points,
        // parkLamps); after the haze, which takes only part of a light; not through fog or rain.
        if (parkRoad) outgoingLight += vec3(1.0, 0.7, 0.42) * 0.028 * uLamps * (1.0 - 0.5 * skyHaze) * (1.0 - max(max(uFogW, uRainW), uMistW));
        #include <opaque_fragment>`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>`,
      );
  };
  return material;
}

/**
 * Searchlights sweeping the sky from the towers' tops after dark: each a long thin beam turned to face the camera,
 * added onto the sky, swinging slowly about the vertical on its own step; at its foot the lamp itself, a bright point.
 * `feet`: map x, height, map y.
 * Looked at against photos (12-15, the user: make them like real ones; Commons「Searchlights at the W at Bonifacio High
 * Street, Manila」, rooftop sky-beams, and「Tribute in Light (air force 4)」from across the river): a beam is brightest
 * where it leaves the lamp, with a bright spot there, narrow, soft at the edges with a brighter core, see-through, and
 * fades away as it climbs; bluish white. Till then: a parabola across (hard grey edges, a rod), no lamp, the foot a flat
 * cut end hanging in the air.
 */
function searchlights(feet: [number, number, number][]): THREE.Mesh {
  const LONG = 1400, FOOT = 14, TIP = 110, LAMP = 24;
  const base: number[] = [], along: number[] = [], side: number[] = [], phase: number[] = [], index: number[] = [];
  feet.forEach(([x, h, y], k) => {
    // The beam (aAlong 0 at the lamp, 1 at the far end), then the lamp's glow (aAlong -1, aPhase carrying the corner).
    let v = base.length / 3;
    for (const [a, s] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
      base.push(x, h + 1.5, -y); along.push(a); side.push(s); phase.push(k * 2.399 + 0.7);
    }
    index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    v = base.length / 3;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      base.push(x, h + 3, -y); along.push(-1); side.push(sx); phase.push(sy);
    }
    index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1));
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({
    uniforms: { uShowTime: SHOW_TIME, uShowOn: SHOW_ON, uNight: NIGHT, uWindows: WINDOWS, uFogW: FOG, uRainW: RAIN },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: `
      attribute float aAlong; attribute float aSide; attribute float aPhase;
      uniform float uShowTime;
      varying vec3 vBeam;
      varying float vPhase;
      void main() {
        vPhase = aPhase;
        if (aAlong < -0.5) {
          // The lamp: a square facing the camera.
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 at = position + (right * aSide + up * aPhase) * ${LAMP.toFixed(1)};
          vBeam = vec3(aSide, aPhase, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
          return;
        }
        // Leaning up to 35° from the vertical, the lean turning slowly round.
        float lean = 0.25 + 0.36 * (0.5 + 0.5 * sin(uShowTime * 0.21 + aPhase * 1.7));
        float turn = uShowTime * 0.13 * (mod(aPhase, 2.0) < 1.0 ? 1.0 : -1.0) + aPhase;
        vec3 dir = vec3(sin(lean) * cos(turn), cos(lean), sin(lean) * sin(turn));
        vec3 at = position + dir * (aAlong * ${LONG.toFixed(1)});
        vec3 across = normalize(cross(dir, cameraPosition - at));
        at += across * aSide * mix(${FOOT.toFixed(1)}, ${TIP.toFixed(1)}, aAlong);
        vBeam = vec3(aSide, aAlong, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
      }`,
    fragmentShader: `
      uniform float uNight; uniform float uWindows; uniform float uFogW; uniform float uRainW; uniform float uShowOn; uniform float uShowTime;
      varying vec3 vBeam;
      varying float vPhase;
      void main() {
        float on = uNight * smoothstep(0.15, 0.45, uWindows) * (1.0 - max(uFogW, uRainW * 0.75)) * uShowOn;
        float x2 = vBeam.x * vBeam.x;
        float a;
        vec3 col;
        if (vBeam.z > 0.5) {
          // The lamp: a hot white point in a soft blue-white glow.
          float r2 = x2 + vBeam.y * vBeam.y;
          a = exp(-r2 * 3.0) * 0.4 + exp(-r2 * 40.0) * 0.8;
          col = mix(vec3(0.8, 0.82, 0.88), vec3(1.0), exp(-r2 * 70.0));
        } else {
          // (max: at the beam's far edge the interpolated vBeam.y comes out a hair over 1; ISSUES B175 复发.)
          float y = clamp(vBeam.y, 0.0, 1.0);
          // Soft across, a brighter core; brightest at the lamp, fading as it climbs, gone at the end.
          // (12-15, the user: too bright, too clear, no feel of going through the haze. Now wider and mostly the soft
          // glow, only a faint core; thicker and thinner patches of haze drifting along it; greyed toward the haze;
          // dimmer, and lost sooner as it climbs.)
          float patches = 0.6 + 0.4 * sin(y * 21.0 + uShowTime * 0.35 + vPhase * 3.1) * sin(y * 8.3 - uShowTime * 0.22 + vPhase);
          a = (exp(-x2 * 2.2) * 0.5 + exp(-x2 * 10.0) * 0.18) * (exp(-y * 3.6) * 0.85 + 0.15) * pow(1.0 - y, 2.6) * patches;
          // (Just above the lamp the beam is lost in its glow: no cut end in the air.)
          a *= mix(0.85, 1.0, smoothstep(0.0, 0.01, y));
          col = vec3(0.8, 0.82, 0.88);
        }
        gl_FragColor = vec4(col * a * on * 0.2, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'skyline-beams';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Paints a geometry one colour (as vertex colours). */
function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const geometry = g.index ? g.toNonIndexed() : g;
  geometry.computeVertexNormals();
  const c = new THREE.Color(color);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.deleteAttribute('uv');
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * The Gate to the East (东方之门, 301.8 m), as 百度全景 shows it (2016–2022, from 苏州大道西 down
 * its axis and from 星港街 side-on; docs/ISSUES.md B6): two towers joined from about 236 m up over
 * a tall arch. Face-on it is a flat-topped block 188 m wide (its OpenStreetMap outline is 191 m: two towers about 60 m
 * across and the arch between; 160 m till B177 read narrow) with straight, upright sides, the arch
 * 64 m wide at the ground and rounding to a point; side-on it is a slab about 55 m thick that
 * narrows from some 120 m up to a rounded tip, like a pen nib. The arch runs through it some 10°
 * north of east (its footprint on OpenStreetMap), down the axis of the lakeside business district.
 * Silver glass all over with fine upright mullions (the shader's Gate facade), the arch's soffit a
 * shade darker. Built about its foot, then moved to (x, y).
 */
function gateToTheEast(sb: SkyBuilder, x: number, y: number): void {
  const H = 301.8, W = 94, APEX = 236, ARCH = 32, T = 27.5, TAPER = 120;
  // Half-width of the arch at height h (0 above its apex), and half the thickness.
  const arch = (h: number) => (h >= APEX ? 0 : ARCH * Math.sqrt(1 - (h / APEX) ** 1.6));
  const thick = (h: number) => (h <= TAPER ? T : Math.max(3, T * Math.sqrt(1 - ((h - TAPER) / (H - TAPER + 6)) ** 2)));
  // Heights of the rows: closer together where the arch closes and where the slab rounds off.
  const rows: number[] = [];
  for (let h = 0; h < APEX - 30; h += 12) rows.push(h);
  for (let h = APEX - 30; h < APEX; h += 4) rows.push(h);
  for (let h = APEX; h < H; h += 6) rows.push(h);
  rows.push(H);
  // (Deeper than the towers round it since B178: at '#9eb0bf' under the far haze it was the sky's own colour, a pale ghost.)
  const glass = new THREE.Color('#4f6880'), soffit = new THREE.Color('#3d5266'), edge = new THREE.Color('#8fa3b4');
  const from = sb.count;
  // Local frame: x through the arch (east), y up, z = −north (scene axes); v is the map north offset.
  const P = (u: number, h: number, v: number) => [u, h, -v];
  const face = (a: number[], b: number[], c: number[], d: number[], color: THREE.Color, out: number[], us: number[]) => {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    if (n.dot(new THREE.Vector3(...out)) < 0) n.negate();
    sb.quad(a, b, c, d, n, color, us, Kind.Gate, H);
  };
  for (let i = 0; i + 1 < rows.length; i++) {
    const h0 = rows[i], h1 = rows[i + 1];
    const t0 = thick(h0), t1 = thick(h1), a0 = arch(h0), a1 = arch(h1);
    for (const side of [1, -1]) {
      // East and west faces of this leg (or of the bridge above the arch), in eight columns; u runs across the face.
      for (let k = 0; k < 8; k++) {
        const v00 = side * (a0 + ((W - a0) * k) / 8), v01 = side * (a0 + ((W - a0) * (k + 1)) / 8);
        const v10 = side * (a1 + ((W - a1) * k) / 8), v11 = side * (a1 + ((W - a1) * (k + 1)) / 8);
        for (const u of [1, -1]) face(P(u * t0, h0, v00), P(u * t0, h0, v01), P(u * t1, h1, v11), P(u * t1, h1, v10), glass, [u, 0, 0], [v00, v01, v11, v10]);
      }
      // The outer side wall; u runs through the slab.
      face(P(-t0, h0, side * W), P(t0, h0, side * W), P(t1, h1, side * W), P(-t1, h1, side * W), glass, [0, 0, -side], [-t0, t0, t1, -t1]);
      // The arch's inner face (its soffit near the top), with a bright metal edge where it meets the faces.
      if (h0 < APEX) {
        const steep = a0 - a1 > 4 * (h1 - h0);
        face(P(-t0, h0, side * a0), P(t0, h0, side * a0), P(t1, h1, side * a1), P(-t1, h1, side * a1), steep ? soffit : edge, [0, steep ? -1 : 0, side], [-t0, t0, t1, -t1]);
      }
    }
  }
  // The thin ridge along the top.
  const tt = thick(H);
  face(P(-tt, H, -W), P(tt, H, -W), P(tt, H, W), P(-tt, H, W), glass, [0, 1, 0], [0, 0, 0, 0]);
  // Turned so the arch runs 10° north of east.
  sb.transform(from, new THREE.Matrix4().makeTranslation(x, 0, -y).multiply(new THREE.Matrix4().makeRotationY(0.17)));
}

/**
 * Suzhou IFS (苏州国际金融中心, 450 m) on its OpenStreetMap footprint: blue glass, tapering as it
 * rises, the top floors drawn in to a slimmer crown.
 */
function suzhouIfs(sb: SkyBuilder, ring: [number, number][]): void {
  const glass = new THREE.Color('#8fa7b8'), crown = new THREE.Color('#b9c7d1');
  const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const at = (s: number) => ring.map(([x, y]) => [cx + (x - cx) * s, cy + (y - cy) * s] as [number, number]);
  // In bands, each a little narrower than the one below.
  const bands = [[0, 120, 1, 0.95], [120, 260, 0.95, 0.86], [260, 380, 0.86, 0.76], [380, 418, 0.76, 0.7]];
  for (const [h0, h1, s0, s1] of bands) sb.prism(at(s0), h0, h1, glass, Kind.Glass, 418, s1 / s0);
  sb.prism(at(0.58), 418, 450, crown, Kind.Glass, 450, 0.7);
}

/** Tiger Hill (虎丘): a wooded hill with the leaning brick Yunyan Pagoda (云岩寺塔, 47 m) on top. */
function tigerHill(): THREE.BufferGeometry {
  const hill = new THREE.SphereGeometry(170, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.2, 0.85);
  const parts = [paint(hill, '#55704a')];
  const tiers = 7, base = 31, height = 47, r0 = 7.5;
  for (let i = 0; i < tiers; i++) {
    const r = r0 * (1 - (0.3 * i) / tiers);
    const h = height / tiers;
    parts.push(paint(new THREE.CylinderGeometry(r * 0.94, r, h * 0.78, 8).translate(0, base + i * h + h * 0.39, 0), '#8c6d4f'));
    parts.push(paint(new THREE.CylinderGeometry(r * 0.9, r * 1.18, h * 0.22, 8).translate(0, base + i * h + h * 0.89, 0), '#5d4a39'));
  }
  // It leans some 3° (the top is over 2 m off true).
  const pagoda = merge(parts.slice(1));
  pagoda.translate(0, -base, 0).rotateZ(-0.05).rotateX(0.02).translate(0, base, 0);
  return merge([parts[0], pagoda]);
}

/** Puts up a building of skyline.json (or a generated one) on its ring: walls and roof, a crown on the tall towers, a lift house on the flats. */
function addBuilding(sb: SkyBuilder, ring: [number, number][], kind: number, h: number, h0: number, seed: number): void {
  const palette = PALETTES[kind] ?? PALETTES[Kind.Low];
  const color = palette[seed % palette.length];
  if ((kind === Kind.Glass || kind === Kind.Stone) && h > 90) {
    // The top floors set back: plant rooms and a lit crown.
    const c = Math.min(14, h * 0.06);
    sb.prism(ring, h0, h - c, color, kind, h - c);
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    sb.prism(ring.map(([x, y]) => [cx + (x - cx) * 0.84, cy + (y - cy) * 0.84]), h - c, h, color, kind, h);
    return;
  }
  sb.prism(ring, h0, h, color, kind, h);
  if (kind === Kind.Flats && h > 40) {
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    // (The stair and lift house on the roof: a plain box. Till 12-15 a Low block, whose ribbon window lit at night made
    // a glowing light box on every high-rise roof; ISSUES B260 待办 ⑤.)
    sb.prism(ring.map(([x, y]) => [cx + (x - cx) * 0.3, cy + (y - cy) * 0.3]), h, h + 4, color, Kind.Plain, h + 4);
  }
}

/** How far past the map's edge the outskirts run (m); the generated estates carry on beyond. */
const OUTSKIRTS = 1500;

/**
 * The town round the map, where the map's own houses stop: as the satellite shows it all round the moat
 * (Esri, ISSUES B89), 小区 after 小区 of five- and six-storey walk-up slabs (新村) in rows facing south, their
 * pitched roofs grey (Suzhou's 平改坡) or red tile, trees between the rows; here and there an estate of
 * 11–30 storey towers, two- to four-storey shops and offices, a park; main roads every 300–450 m lined
 * with plane trees. Everything is on a 20 m grid of cells, and only where the map has nothing within a cell
 * (buildings, roads, water, green, squares, the station) and outside the moat, clear of `standing` (the
 * skyline's own buildings, as boxes). Into `sb` go the buildings
 * and trees; into `gb` the ground: asphalt streets, courtyard lawns and paved forecourts.
 */
function outskirts(
  sb: SkyBuilder,
  gb: SkyBuilder,
  world: WorldData,
  standing: [number, number, number, number][],
  reserved: (x: number, y: number) => boolean,
  project: (lat: number, lon: number) => [number, number],
  heads: number[] = [],
): (x: number, y: number) => boolean {
  const { minX, minY, maxX, maxY } = world.bounds;
  // CELL: the grid of what the map has; BLOCK: the main roads' (one block of asphalt wide).
  const CELL = 5, BLOCK = 20;
  const x0 = Math.floor((minX - OUTSKIRTS) / BLOCK) * BLOCK, y0 = Math.floor((minY - OUTSKIRTS) / BLOCK) * BLOCK;
  const cols = Math.ceil((maxX + OUTSKIRTS - x0) / CELL), rows = Math.ceil((maxY + OUTSKIRTS - y0) / CELL);
  // 1: the map has something here; 2: a generated tower stands here.
  const taken = new Uint8Array(cols * rows);
  const ci = (x: number) => Math.floor((x - x0) / CELL), cj = (y: number) => Math.floor((y - y0) / CELL);
  const markBox = (ax: number, ay: number, bx: number, by: number, v = 1) => {
    for (let i = Math.max(0, ci(ax)); i <= Math.min(cols - 1, ci(bx)); i++) for (let j = Math.max(0, cj(ay)); j <= Math.min(rows - 1, cj(by)); j++) taken[j * cols + i] |= v;
  };
  const markLine = (p: number[], r: number) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const n = Math.max(1, Math.ceil(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / 8));
      for (let s = 0; s <= n; s++) {
        const x = p[i] + ((p[i + 2] - p[i]) * s) / n, y = p[i + 1] + ((p[i + 3] - p[i + 1]) * s) / n;
        markBox(x - r, y - r, x + r, y + r);
      }
    }
  };
  const markPoly = (r: number[]) => {
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    for (let i = 0; i + 1 < r.length; i += 2) {
      ax = Math.min(ax, r[i]); bx = Math.max(bx, r[i]); ay = Math.min(ay, r[i + 1]); by = Math.max(by, r[i + 1]);
    }
    // A row of cells at a time (ISSUES F25): where the ring's edges cross the row, worked out once for the row by
    // inRing's own sum, then each cell inside when an odd number of them lie east of it: what inRing answers for the
    // cell, without walking the whole ring again for every cell (3.9 s of the loading, the moat's and the parks' rings).
    const cross: number[] = [];
    for (let j = Math.max(0, cj(ay)); j <= Math.min(rows - 1, cj(by)); j++) {
      const y = y0 + (j + 0.5) * CELL;
      cross.length = 0;
      for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
        const yi = r[i + 1], yj = r[k + 1];
        if (yi > y !== yj > y) cross.push(((r[k] - r[i]) * (y - yi)) / (yj - yi) + r[i]);
      }
      if (!cross.length) continue;
      for (let i = Math.max(0, ci(ax)); i <= Math.min(cols - 1, ci(bx)); i++) {
        const x = x0 + (i + 0.5) * CELL;
        let inside = false;
        for (let c = 0; c < cross.length; c++) if (x < cross[c]) inside = !inside;
        if (inside) taken[j * cols + i] |= 1;
      }
    }
    markLine([...r, r[0], r[1]], 2);
  };
  for (const b of world.buildings) {
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    for (let i = 0; i + 1 < b.p.length; i += 2) {
      ax = Math.min(ax, b.p[i]); bx = Math.max(bx, b.p[i]); ay = Math.min(ay, b.p[i + 1]); by = Math.max(by, b.p[i + 1]);
    }
    markBox(ax - 4, ay - 4, bx + 4, by + 4);
  }
  for (let i = 0; i + 6 < world.infill.length; i += 7) {
    const r = Math.hypot(world.infill[i + 3], world.infill[i + 4]) + 4;
    markBox(world.infill[i] - r, world.infill[i + 1] - r, world.infill[i] + r, world.infill[i + 1] + r);
  }
  for (const r of world.roads) markLine(r.p, r.w / 2 + 6);
  for (const w of world.water.lines) markLine(w.p, w.w / 2 + 4);
  for (const p of [...world.water.polys, ...world.green, ...world.plazas]) markPoly(p.p);
  if (world.boundary) markPoly(world.boundary);
  if (world.station) {
    // The station (stationLayout.ts's frame: u along its front, v toward it) and the tracks behind it.
    const { o, a } = world.station, ux = Math.cos(a), uy = Math.sin(a);
    const ring: number[] = [];
    for (const [u, v] of [[-170, -60], [300, -60], [300, 420], [-170, 420]]) ring.push(o[0] + ux * u - uy * v, o[1] + uy * u + ux * v);
    markPoly(ring);
  }
  for (const [ax, ay, bx, by] of standing) markBox(ax - 8, ay - 8, bx + 8, by + 8, 2);
  // Tiger Hill and its park.
  {
    const [hx, hy] = project(31.3381, 120.576);
    markBox(hx - 260, hy - 230, hx + 260, hy + 230);
  }
  const bcols = Math.ceil(cols / 4), brows = Math.ceil(rows / 4);
  const reservedBlock = new Uint8Array(bcols * brows);
  for (let j = 0; j < brows; j++) for (let i = 0; i < bcols; i++) reservedBlock[j * bcols + i] = reserved(x0 + (i + 0.5) * BLOCK, y0 + (j + 0.5) * BLOCK) ? 1 : 0;
  const isReserved = (i: number, j: number) => reservedBlock[(j >> 2) * bcols + (i >> 2)] === 1;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= cols || j >= rows ? 1 : taken[j * cols + i]);
  /** Open ground for the outskirts: nothing of the map's in this cell or the ones round it. */
  const open = (i: number, j: number) => {
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (at(i + di, j + dj) & 1) return false;
    return !isReserved(i, j);
  };
  const openCells = new Uint8Array(cols * rows), groundCells = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      openCells[j * cols + i] = open(i, j) ? 1 : 0;
      // The ground runs up to the map's own (the houses keep a cell more).
      groundCells[j * cols + i] = !(taken[j * cols + i] & 1) && !isReserved(i, j) ? 1 : 0;
    }
  }
  /** A footprint (map x, y corners) stands only on open cells, clear of the generated towers. */
  const fits = (pts: [number, number][]) => {
    let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
    for (const [x, y] of pts) {
      ax = Math.min(ax, x); bx = Math.max(bx, x); ay = Math.min(ay, y); by = Math.max(by, y);
    }
    for (let i = ci(ax); i <= ci(bx); i++) for (let j = cj(ay); j <= cj(by); j++) if (i < 0 || j < 0 || i >= cols || j >= rows || !openCells[j * cols + i] || taken[j * cols + i] & 2) return false;
    return true;
  };

  const rand = mulberry32(20261030);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  // Main roads: lines of cells, 300–460 m apart each way (one cell, 20 m, of asphalt).
  const cuts = (n: number) => {
    const out: number[] = [];
    for (let c = Math.floor(rand() * 8); c < n; c += 15 + Math.floor(rand() * 9)) out.push(c);
    out.push(n);
    return out;
  };
  const xc = cuts(Math.ceil(cols / 4)), yc = cuts(Math.ceil(rows / 4));
  const xs = new Set(xc), ys = new Set(yc);
  const isStreet = (i: number, j: number) => xs.has(i >> 2) || ys.has(j >> 2);

  const ROOF = { grey: new THREE.Color('#62666c'), red: new THREE.Color('#82615a') };
  const WALLS = PALETTES[Kind.Flats];
  const LEAVES = ['#5c7742', '#668148', '#55703d', '#6f8a4f', '#4f6a3a'].map((c) => new THREE.Color(c));
  const TRUNK = new THREE.Color('#5a4c3e');
  const GROUND = { asphalt: new THREE.Color('#55575a'), lawn: new THREE.Color('#7b8a62'), paved: new THREE.Color('#a29d91'), park: new THREE.Color('#7c9763') };
  const up = new THREE.Vector3(0, 1, 0);

  /**
   * A tree: a rounded crown (a double pyramid with soft normals) and, within 500 m of the map where it
   * can be made out, a three-sided trunk.
   */
  const tree = (x: number, y: number, s: number) => {
    const h = 2.4 * s, r = (2.6 + rand() * 1.4) * s, top = h + (5 + rand() * 3) * s;
    if (Math.max(minX - x, x - maxX, minY - y, y - maxY) < 500) {
      const t = 0.25 * s;
      const ring: [number, number][] = [0, 1, 2].map((k) => [x + Math.cos((k * 2 * Math.PI) / 3) * t, y + Math.sin((k * 2 * Math.PI) / 3) * t]);
      sb.prism(ring, 0, h + 0.5, TRUNK, Kind.Plain, 0, 1, 0, false);
    }
    // Two rings of five, the upper one narrower and turned, so the crown reads round rather than a diamond.
    const leaf = pick(LEAVES), z1 = h + (top - h) * 0.38, z2 = h + (top - h) * 0.75;
    const base = sb.count;
    sb.vertex(x, top, -y, up, leaf, 0, Kind.Plain, 0);
    sb.vertex(x, h, -y, new THREE.Vector3(0, -1, 0), leaf, 0, Kind.Plain, 0);
    const a0 = rand() * Math.PI;
    for (const [z, rr, turn, ny] of [[z1, r, 0, 0.1], [z2, r * 0.72, Math.PI / 5, 0.6]]) {
      for (let k = 0; k < 5; k++) {
        const a = a0 + turn + (k * 2 * Math.PI) / 5, q = rr * (0.88 + rand() * 0.24);
        sb.vertex(x + Math.cos(a) * q, z, -(y + Math.sin(a) * q), new THREE.Vector3(Math.cos(a), ny, -Math.sin(a)).normalize(), leaf, 0, Kind.Plain, 0);
      }
    }
    const lo = base + 2, hi = base + 7;
    for (let k = 0; k < 5; k++) {
      const k1 = (k + 1) % 5;
      // Underside, the band between the rings, the cap.
      sb.index.push(base + 1, lo + k1, lo + k);
      sb.index.push(lo + k, lo + k1, hi + k, lo + k1, hi + k1, hi + k);
      sb.index.push(base, hi + k, hi + k1);
    }
  };

  /** A walk-up slab: centre, long side along angle ang, l by d, walls up to h, a gable roof rising `rise`. */
  const slab = (x: number, y: number, ang: number, l: number, d: number, h: number, roof: THREE.Color | null, wall: THREE.Color) => {
    const c = Math.cos(ang), s = Math.sin(ang);
    const P = (u: number, v: number): [number, number] => [x + u * c - v * s, y + u * s + v * c];
    const ring = [P(-l / 2, -d / 2), P(l / 2, -d / 2), P(l / 2, d / 2), P(-l / 2, d / 2)];
    sb.prism(ring, 0, h, wall, Kind.Flats, h, 1, 0, !roof);
    if (!roof) return;
    const o = 0.5, rise = d * 0.3;
    const S = (u: number, v: number, z: number) => {
      const [px, py] = P(u, v);
      return [px, z, -py];
    };
    const L = l / 2 + o, D = d / 2 + o, ridge = h + rise;
    // The two slopes, facing out either side of the ridge.
    for (const side of [-1, 1]) {
      const n = new THREE.Vector3(-s * side * rise, D, -c * side * rise).normalize();
      // (Map v (−s, c) is scene (−s, 0, −c).)
      sb.quad(S(-L, side * D, h - 0.15), S(L, side * D, h - 0.15), S(L, 0, ridge), S(-L, 0, ridge), n, roof, [0, 0, 0, 0], Kind.Plain, 0);
    }
    // The gable ends, in the wall colour.
    for (const end of [-1, 1]) {
      const n = new THREE.Vector3(c * end, 0, -s * end);
      sb.tri(S(end * l / 2, -d / 2, h), S(end * l / 2, d / 2, h), S(end * l / 2, 0, ridge - 0.1), n, wall, Kind.Plain, 0);
    }
  };

  let slabs = 0, trees = 0, others = 0;
  const lots = { xincun: 0, towers: 0, shops: 0, parks: 0 };
  for (let a = 0; a + 1 < xc.length; a++) {
    for (let b = 0; b + 1 < yc.length; b++) {
      // The lot between the main roads, in cells, inside the asphalt.
      const i0 = xc[a] + 1, i1 = xc[a + 1] - 1, j0 = yc[b] + 1, j1 = yc[b + 1] - 1;
      if (i1 < i0 || j1 < j0) continue;
      const lx0 = x0 + i0 * BLOCK, lx1 = x0 + (i1 + 1) * BLOCK, ly0 = y0 + j0 * BLOCK, ly1 = y0 + (j1 + 1) * BLOCK;
      const cx = (lx0 + lx1) / 2, cy = (ly0 + ly1) / 2;
      // How far past the map's edge: the towers grow more common further out.
      const far = Math.max(0, minX - cx, cx - maxX, minY - cy, cy - maxY) / OUTSKIRTS;
      const r = rand();
      // Near the moat the old town's height limits hold: walk-ups, few towers (卫星图, 百度全景 from 盘门 and 胥门).
      const tall = far < 0.25 ? 0.02 : 0.12 + far * 0.3;
      const kind = r < 0.07 ? 'park' : r < 0.16 ? 'shops' : r < 0.16 + tall ? 'towers' : 'xincun';
      lots[kind === 'park' ? 'parks' : kind === 'shops' ? 'shops' : kind]++;
      const inset = 10;
      if (kind === 'xincun' || kind === 'towers') {
        // A lot holds one to six estates of their own, a lane between them; each its own age, height and roof.
        const nx = 1 + Math.floor(rand() * 3), ny = 1 + Math.floor(rand() * 2);
        const sxs = [lx0], sys = [ly0];
        for (let q = 1; q < nx; q++) sxs.push(lx0 + ((lx1 - lx0) * (q + (rand() - 0.5) * 0.4)) / nx);
        for (let q = 1; q < ny; q++) sys.push(ly0 + ((ly1 - ly0) * (q + (rand() - 0.5) * 0.4)) / ny);
        sxs.push(lx1);
        sys.push(ly1);
        for (let qa = 0; qa < nx; qa++) {
          for (let qb = 0; qb < ny; qb++) {
            const ex0 = sxs[qa] + (qa ? 6 : inset), ex1 = sxs[qa + 1] - (qa < nx - 1 ? 6 : inset);
            const ey0 = sys[qb] + (qb ? 6 : inset), ey1 = sys[qb + 1] - (qb < ny - 1 ? 6 : inset);
            const ang = (rand() - 0.5) * 0.2;
            const c = Math.cos(ang), s = Math.sin(ang);
            const ecx = (ex0 + ex1) / 2, ecy = (ey0 + ey1) / 2;
            // Rows in the estate's own frame (turned a little), kept to the part of it inside the box.
            const hu = (ex1 - ex0) / 2, hv = (ey1 - ey0) / 2;
            const place = (u: number, v: number, l: number, d: number): [number, number][] | null => {
              if (Math.abs(u) + l / 2 > hu || Math.abs(v) + d / 2 > hv) return null;
              const x = ecx + u * c - v * s, y = ecy + u * s + v * c;
              const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([pu, pv]) => [x + (pu * l * c - pv * d * s) / 2, y + (pu * l * s + pv * d * c) / 2]);
              return fits(corners) ? corners : null;
            };
            const towerEstate = kind === 'towers' ? rand() < 0.8 : far > 0.25 && rand() < 0.05 + far * 0.2;
            if (!towerEstate) {
              // 新村: rows facing south, 1.1–1.25 times their height apart (the walk-ups' sunlight spacing),
              // the slabs of a row a path apart, the rows not quite in line.
              const storeys = rand() < 0.7 ? 6 : rand() < 0.6 ? 5 : 7;
              const h = storeys * 2.9 + 0.6, d = 10.5 + rand() * 2.5, l0 = 30 + rand() * 24;
              const roofPick = rand(), roof = roofPick < 0.6 ? ROOF.grey : roofPick < 0.82 ? ROOF.red : null;
              const pitch = d + h * (1.1 + rand() * 0.15), gap = 8 + rand() * 9;
              const wall = pick(WALLS);
              for (let v = -hv + d / 2; v + d / 2 <= hv; v += pitch) {
                let u = -hu + rand() * 10;
                while (u < hu) {
                  const l = l0 * (0.75 + rand() * 0.5);
                  const corners = rand() < 0.07 ? null : place(u + l / 2, v, l, d);
                  if (corners) {
                    const x = (corners[0][0] + corners[2][0]) / 2, y = (corners[0][1] + corners[2][1]) / 2;
                    slab(x, y, ang, l, d, h, roof, rand() < 0.85 ? wall : pick(WALLS));
                    slabs++;
                    // Trees along the strip in front (south) of the row.
                    for (let t = -l / 2 + 4; t < l / 2; t += 7 + rand() * 6) {
                      const tv = -d / 2 - 4 - rand() * 4;
                      const tx = x + t * c - tv * s, ty = y + t * s + tv * c;
                      if (rand() < 0.65 && fits([[tx, ty]])) {
                        tree(tx, ty, 0.8 + rand() * 0.3);
                        trees++;
                      }
                    }
                  }
                  u += l + gap;
                }
              }
            } else {
              // 11–30 storey slabs and point blocks with a lift house on top, the rows staggered.
              const storeys = 11 + Math.floor(rand() * 20);
              const h = storeys * 3, w = 22 + rand() * 18, d = 14 + rand() * 6;
              const pu = w + 24 + rand() * 14, pv = d + h * 0.85;
              let row = 0;
              for (let v = -hv + d / 2 + 4; v + d / 2 <= hv; v += pv, row++) {
                for (let u = -hu + w / 2 + 4 + (row % 2) * pu * 0.4; u + w / 2 <= hu; u += pu) {
                  const ring = place(u, v, w, d);
                  if (!ring) continue;
                  addBuilding(sb, ring, Kind.Flats, h * (0.9 + rand() * 0.2), 0, slabs + others * 7);
                  others++;
                  const tx = (ring[1][0] + ring[2][0]) / 2 + 7, ty = ring[1][1] - 6;
                  if (rand() < 0.6 && fits([[tx, ty]])) {
                    tree(tx, ty, 0.9);
                    trees++;
                  }
                }
              }
            }
          }
        }
      } else if (kind === 'shops') {
        // Two- to four-storey blocks along the main roads, a paved forecourt in front, offices now and then.
        for (const [ex0, ey0, ex1, ey1, along] of [[lx0, ly0, lx1, ly0, 0], [lx0, ly1, lx1, ly1, 0], [lx0, ly0, lx0, ly1, 1], [lx1, ly0, lx1, ly1, 1]] as const) {
          const len = Math.hypot(ex1 - ex0, ey1 - ey0), out = along ? (ex0 === lx0 ? 1 : -1) : ey0 === ly0 ? 1 : -1;
          for (let t = 12; t < len - 30; ) {
            const w = 20 + rand() * 26, d = 14 + rand() * 8;
            const office = rand() < 0.12;
            const h = office ? 30 + rand() * 30 : (2 + Math.floor(rand() * 3)) * 3.8;
            const mx = along ? ex0 + out * (8 + d / 2) : ex0 + t + w / 2, my = along ? ey0 + t + w / 2 : ey0 + out * (8 + d / 2);
            const hw = (along ? d : w) / 2, hd = (along ? w : d) / 2;
            const ring: [number, number][] = [[mx - hw, my - hd], [mx + hw, my - hd], [mx + hw, my + hd], [mx - hw, my + hd]];
            if (fits(ring)) {
              addBuilding(sb, ring, office ? Kind.Stone : Kind.Low, h, 0, others * 5 + 1);
              others++;
            }
            t += w + 4 + rand() * 10;
          }
        }
      }
      // Trees in the park, and a few scattered in every lot.
      const n = kind === 'park' ? ((lx1 - lx0) * (ly1 - ly0)) / 300 : ((lx1 - lx0) * (ly1 - ly0)) / (kind === 'shops' ? 4000 : 1600);
      for (let k = 0; k < n; k++) {
        const tx = lx0 + inset + rand() * (lx1 - lx0 - inset * 2), ty = ly0 + inset + rand() * (ly1 - ly0 - inset * 2);
        if (!fits([[tx - 3, ty - 3], [tx + 3, ty + 3]])) continue;
        tree(tx, ty, 0.8 + rand() * 0.5);
        trees++;
      }
      // The lot's ground.
      const lotColour = kind === 'park' ? GROUND.park : kind === 'shops' ? GROUND.paved : GROUND.lawn;
      const fi0 = i0 * 4, fi1 = Math.min(cols - 1, (i1 + 1) * 4 - 1);
      for (let j = j0 * 4; j <= Math.min(rows - 1, (j1 + 1) * 4 - 1); j++) {
        for (let i = fi0; i <= fi1; ) {
          if (!groundCells[j * cols + i]) {
            i++;
            continue;
          }
          let e = i;
          while (e + 1 <= fi1 && groundCells[j * cols + e + 1]) e++;
          const ax = x0 + i * CELL, bx = x0 + (e + 1) * CELL, ay = y0 + j * CELL, by = y0 + (j + 1) * CELL;
          gb.quad([ax, 0.05, -ay], [bx, 0.05, -ay], [bx, 0.05, -by], [ax, 0.05, -by], up, lotColour, [0, 0, 0, 0], Kind.Plain, 0);
          i = e + 1;
        }
      }
    }
  }
  // The main roads: asphalt, with plane trees down both sides.
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; ) {
      const k = j * cols + i;
      if (!isStreet(i, j) || !groundCells[k]) {
        i++;
        continue;
      }
      let e = i;
      while (e + 1 < cols && isStreet(e + 1, j) && groundCells[j * cols + e + 1]) e++;
      const ax = x0 + i * CELL, bx = x0 + (e + 1) * CELL, ay = y0 + j * CELL, by = y0 + (j + 1) * CELL;
      // (top -1: a road, lit by its lamps after dark, as the Park's; ISSUES B260.)
      gb.quad([ax, 0.05, -ay], [bx, 0.05, -ay], [bx, 0.05, -by], [ax, 0.05, -by], up, GROUND.asphalt, [0, 0, 0, 0], Kind.Plain, -1);
      i = e + 1;
    }
  }
  // Their street lamps (12-16, the blind review: the outskirts' streets were an unlit grey-brown board at night): along
  // both kerbs, staggered, every 36 m, the heads 10 m up, where the street is drawn.
  const street = (x: number, y: number) => {
    const i = ci(x), j = cj(y);
    return i >= 0 && j >= 0 && i < cols && j < rows && groundCells[j * cols + i] && isStreet(i, j);
  };
  for (const b of xc) {
    const xa = x0 + b * 4 * CELL, xb = xa + 4 * CELL;
    for (let y = y0, n = 0; y < y0 + rows * CELL; y += 18, n++) {
      const x = n % 2 ? xa + 1.5 : xb - 1.5;
      if (street(x, y) && !ys.has(cj(y) >> 2)) heads.push(x, 10, -y);
    }
  }
  for (const b of yc) {
    const ya = y0 + b * 4 * CELL, yb = ya + 4 * CELL;
    for (let x = x0, n = 0; x < x0 + cols * CELL; x += 18, n++) {
      const y = n % 2 ? ya + 1.5 : yb - 1.5;
      if (street(x, y) && !xs.has(ci(x) >> 2)) heads.push(x, 10, -y);
    }
  }
  const lineTrees = (fixed: number, from: number, to: number, alongX: boolean) => {
    for (let t = from; t < to; t += 9 + rand() * 3) {
      for (const side of [1.5, BLOCK - 1.5]) {
        const x = alongX ? t : fixed + side, y = alongX ? fixed + side : t;
        if (rand() < 0.1) continue;
        const i = ci(x), j = cj(y);
        if (i < 0 || j < 0 || i >= cols || j >= rows || !openCells[j * cols + i]) continue;
        tree(x, y, 1);
        trees++;
      }
    }
  };
  for (const c of xc) lineTrees(x0 + c * BLOCK, y0, y0 + rows * CELL, false);
  for (const c of yc) lineTrees(y0 + c * BLOCK, x0, x0 + cols * CELL, true);
  console.info(`[skyline] outskirts: ${slabs} walk-ups, ${others} other buildings, ${trees} trees; lots ${JSON.stringify(lots)}`);
  // Where they have built (or the map has): for the Park's roads, which run on into them (parkGround).
  return (x, y) => {
    const i = ci(x), j = cj(y);
    return i >= 0 && j >= 0 && i < cols && j < rows && ((taken[j * cols + i] & 3) !== 0 || !groundCells[j * cols + i]);
  };
}

/**
 * Whether a point of the Park (its own metres) stands under one of the Blender towers: inside a face of theirs that
 * looks up (roofs, the mall's and the podiums' tops). The models are about the Gate's place in the Park's data.
 */
function modelCover(models: SkyModel[], at: [number, number]): (x: number, y: number) => boolean {
  const tris: number[][] = [];
  for (const m of models) {
    for (const part of m.parts) {
      for (let k = 0; k + 8 < part.pos.length; k += 9) {
        if (part.nor[k + 1] < 0.6) continue;
        const t = [0, 3, 6].flatMap((o) => [part.pos[k + o] + at[0], -part.pos[k + o + 2] + at[1]]);
        tris.push([...t, Math.min(t[0], t[2], t[4]), Math.max(t[0], t[2], t[4]), Math.min(t[1], t[3], t[5]), Math.max(t[1], t[3], t[5])]);
      }
    }
  }
  return (x, y) =>
    tris.some(([ax, ay, bx, by, cx, cy, x0, x1, y0, y1]) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return false;
      const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by), d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy), d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    });
}

/**
 * The words the Gate's screen shows down each leg (the user, 12-15「可以出现一些字，垂直排列，例如：我❤️苏州」; the 2016
 * night photo has a column of characters down each leg): four characters a column, one message a column of the
 * canvas, white with the heart red, read by the shader as LED dots.
 */
/** The Gate's place in the scene (x, z), set when the skyline is built. */
const GATE_AT = { value: new THREE.Vector2(1e9, 1e9) };
// In pairs, like a couplet: the first down the right leg (as seen from the west), the second down the left.
const GATE_WORDS = [
  '我♥苏州', '我♥苏州',
  '上有天堂', '下有苏杭',
  '小桥流水', '粉墙黛瓦',
  '姑苏城外', '金鸡湖畔',
  '吴侬软语', '平江烟雨',
  '人间天堂', '东方之门',
  '园林之城', '江南水乡',
  '欢迎回家', '晚安苏州',
];
/** Seconds each pair of words stands on the Gate. */
const GATE_PAIR_S = 12;
const gateTexts = new Map<number, THREE.CanvasTexture>();
/** The words on a canvas, one 64 px cell a character; blurred by `blur` px (1: for the dashes; 9: the glow). */
function gateTextTexture(blur: number): THREE.Texture {
  const had = gateTexts.get(blur);
  if (had) return had;
  const C = 64, canvas = document.createElement('canvas');
  canvas.width = C * GATE_WORDS.length;
  canvas.height = C * 4;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${Math.round(C * 0.9)}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
  if (blur) g.filter = `blur(${blur}px)`;
  GATE_WORDS.forEach((word, i) =>
    [...word].forEach((ch, k) => {
      g.fillStyle = ch === '♥' ? '#ff2a48' : '#ffffff';
      g.fillText(ch, C * (i + 0.5), C * (k + 0.5));
    }),
  );
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  // (No mipmaps: the shader jumps between columns of the canvas, and a mip picked across the jump drew a grey box round
  // every character.)
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  gateTexts.set(blur, tex);
  return tex;
}

/** Night colours of the Blender towers' lights, by slot (LED_KIND + slot is the facade kind); filled as they are read. */
const LED_KIND = 8;
const LED_SLOTS = 8;
const LED_COLORS: THREE.Color[] = Array.from({ length: LED_SLOTS }, () => new THREE.Color(0, 0, 0));
const LED_CBD: number[] = Array.from({ length: LED_SLOTS }, () => 0);
const ledSlots = new Map<string, number>();
function ledSlot(c: THREE.Color, mode: number): number {
  const key = `${c.getHexString()}${mode}`;
  let slot = ledSlots.get(key);
  if (slot === undefined) {
    slot = Math.min(ledSlots.size, LED_SLOTS - 1);
    ledSlots.set(key, slot);
    LED_COLORS[slot].copy(c);
    LED_CBD[slot] = mode;
  }
  return slot;
}

/** The facade kind a Blender material's kind names. */
const MODEL_KINDS: Record<string, number> = { lines: Kind.Lines, glass: Kind.Glass, stone: Kind.Stone, flats: Kind.Flats, low: Kind.Low, gate: Kind.Gate, plain: Kind.Plain };

/** Puts one Blender tower into the skyline at the Gate's place `gate`, its heights through `held` (map x, y, height). */
function addModel(sb: SkyBuilder, m: SkyModel, gate: [number, number], held: (x: number, y: number, h: number) => number): void {
  let cx = 0, cz = 0, n = 0;
  for (const part of m.parts) for (let k = 0; k < part.pos.length; k += 3) { cx += part.pos[k]; cz += part.pos[k + 2]; n++; }
  const x = gate[0] + cx / n, y = gate[1] - cz / n;
  const s = Math.min(1, held(x, y, m.top) / m.top);
  const nv = new THREE.Vector3();
  for (const part of m.parts) {
    const kind = part.night && (part.kind === 'led' || part.kind === 'cbd' || part.kind === 'flood') ? LED_KIND + ledSlot(part.night, part.kind === 'cbd' ? 1 : part.kind === 'flood' ? 2 : 0) : (MODEL_KINDS[part.kind] ?? Kind.Plain);
    for (let k = 0; k < part.u.length; k++) {
      nv.set(part.nor[k * 3], part.nor[k * 3 + 1] / s, part.nor[k * 3 + 2]).normalize();
      sb.index.push(sb.vertex(part.pos[k * 3] + gate[0], part.pos[k * 3 + 1] * s, part.pos[k * 3 + 2] - gate[1], nv, part.day, part.u[k], kind, m.top * s));
    }
  }
}

/**
 * The Park's ground (ISSUES B260, 12-16): its water (金鸡湖, 独墅湖, the rivers and ponds) and its main roads from
 * OpenStreetMap (scripts/fetch-skyline-ground.mjs), moved in with its towers. Till then the towers stood on the bare
 * grey plain: no lake by the Gate, and at night nothing lit between the towers. The water clear of the map (60 m),
 * whose own is drawn; the roads past the generated outskirts (OUTSKIRTS). The roads' lamps (both sides, every 36 m, the heads 10 m up) go into `heads`.
 */
function parkGround(
  gb: SkyBuilder,
  ground: { roads: number[][]; water: number[][] },
  [dx, dy]: [number, number],
  outside: (x: number, y: number, margin: number) => boolean,
  heads: number[],
  built: (x: number, y: number) => boolean,
): void {
  const up = new THREE.Vector3(0, 1, 0);
  const water = new THREE.Color('#5d6f78'), asphalt = new THREE.Color('#4f5154');
  for (const w of ground.water) {
    const ring: [number, number][] = [];
    for (let i = 0; i + 1 < w.length; i += 2) ring.push([w[i] + dx, w[i + 1] + dy]);
    if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
    if (ring.length < 3 || !ring.every(([x, y]) => outside(x, y, 60))) continue;
    // Each triangle wound to face up (roof() came out facing down for these rings: 金鸡湖 unseen from above, 12-16).
    const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), []);
    const base = gb.count;
    for (const [x, y] of ring) gb.vertex(x, 0.03, -y, up, water, 0, Kind.Plain, -2);
    for (const [i, j, k] of tris) {
      // Facing up (+y in the scene) when counter-clockwise in map x, y.
      const ccw = (ring[j][0] - ring[i][0]) * (ring[k][1] - ring[i][1]) - (ring[j][1] - ring[i][1]) * (ring[k][0] - ring[i][0]) > 0;
      gb.index.push(base + i, ...(ccw ? [base + j, base + k] : [base + k, base + j]));
    }
  }
  const LAMP_EVERY = 36;
  for (const r of ground.roads) {
    const half = r[0] / 2, oneway = r[0] < 13;
    let carry = LAMP_EVERY / 2;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const ax = r[i] + dx, ay = r[i + 1] + dy, bx = r[i + 2] + dx, by = r[i + 3] + dy;
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 0.1) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy * half, ny = ux * half;
      // In 10 m pieces: past the generated outskirts the whole road; among them (they have streets of their own) only
      // where they have not built, so a road runs on into them and stops at an estate, not at a ruled line where they
      // begin (blind review, 12-16); none on the map.
      const pieces: [number, number][] = [];
      const STEP = 10;
      for (let d = 0; d < len; d += STEP) {
        const e = Math.min(len, d + STEP), m = (d + e) / 2, mx = ax + ux * m, my = ay + uy * m;
        const ok = outside(mx, my, OUTSKIRTS) || (outside(mx, my, 60) && !built(mx, my) && !built(mx + nx, my + ny) && !built(mx - nx, my - ny));
        if (!ok) continue;
        if (pieces.length && Math.abs(pieces[pieces.length - 1][1] - d) < 1e-6) pieces[pieces.length - 1][1] = e;
        else pieces.push([d, e]);
      }
      for (const [d0, d1] of pieces) {
        // (Each piece a little longer at both ends, so the joints at bends are not gaps.)
        const ext = Math.min(half, 4);
        const p0x = ax + ux * (d0 - ext), p0y = ay + uy * (d0 - ext), p1x = ax + ux * (d1 + ext), p1y = ay + uy * (d1 + ext);
        gb.quad(
          [p0x + nx, 0.06, -(p0y + ny)], [p0x - nx, 0.06, -(p0y - ny)],
          [p1x - nx, 0.06, -(p1y - ny)], [p1x + nx, 0.06, -(p1y + ny)],
          up, asphalt, [0, 0, 0, 0], Kind.Plain, -1,
        );
        // Lamps: a one-way half of a divided road along its outer (right-hand) kerb only, else both kerbs: two rows
        // to a road, not four (blind review, 12-16).
        for (let d = Math.max(d0, carry + Math.ceil((d0 - carry) / LAMP_EVERY) * LAMP_EVERY); d < d1; d += LAMP_EVERY) {
          const px = ax + ux * d, py = ay + uy * d, k = (half + 1.5) / half;
          heads.push(px - nx * k, 10, -(py - ny * k));
          if (!oneway) heads.push(px + nx * k, 10, -(py + ny * k));
        }
      }
      carry = ((carry - len) % LAMP_EVERY + LAMP_EVERY) % LAMP_EVERY;
    }
  }
}

/**
 * The heads of the Park's street lamps after dark (ISSUES B260, 12-16): small warm points, as rows of sodium lamps
 * show along the roads in every night photo of the Park. With the town's lamps (night.ts LAMPS), dimmed with the
 * distance and put out by fog and rain. Held to just over white: brighter, the bloom prints copies beside a point.
 */
function parkLamps(heads: number[]): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(heads), 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { uOn: LAMPS, uFogW: FOG, uRainW: RAIN, uMistW: MIST },
    vertexShader: `
      uniform float uOn; uniform float uFogW; uniform float uRainW; uniform float uMistW;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = -mv.z;
        vA = uOn * exp(-d / 7000.0) * (1.0 - max(max(uFogW, uRainW), uMistW));
        gl_PointSize = clamp(1600.0 / d, 1.5, 4.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = vA * (1.0 - smoothstep(0.35, 1.0, r));
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(1.0, 0.74, 0.45) * a * 1.05, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'park-lamps';
  points.frustumCulled = false;
  points.matrixAutoUpdate = false;
  return points;
}

export function buildSkyline(world: WorldData, haze: THREE.Color, park: SkylineData | null = null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'skyline';
  const project = projector(world);
  const { minX, minY, maxX, maxY } = world.bounds;
  const k = world.meta.scale ?? 1;
  const outside = (x: number, y: number, margin: number) => x < minX - margin || x > maxX + margin || y < minY - margin || y > maxY + margin;
  const lat0 = world.meta.origin.lat, lon0 = world.meta.origin.lon;
  const [kx] = project(lat0, lon0 + 1), [, ky] = project(lat0 + 1, lon0);
  const inLake = (x: number, y: number, pad: number) =>
    LAKES.some((l) => {
      const [cx, cy] = project(l.lat, l.lon);
      return ((x - cx) / (l.dLon * kx + pad)) ** 2 + ((y - cy) / (l.dLat * ky + pad)) ** 2 < 1;
    });
  const sb = new SkyBuilder();

  // ----- the Park, at its real size -----
  // On a shrunken map it keeps its real size and spacing and moves in as one piece, as far from the
  // old town's edge as it really is: from the east moat the Gate stands as high as it does from the
  // real one (百度全景 from 干将东路 at 相门, B73).
  let gate = project(31.31889, 120.67472);
  let parkBox: [number, number, number, number] | null = null;
  /** A Park tower's height as drawn (the towers round the Gate held under it, see below). */
  let underGate = (_x: number, _y: number, h: number) => h;
  const parkFeet: [number, number, number, number][] = [];
  let modelled = false;
  /** How far the Park is moved in, as one piece (below). */
  let parkShift: [number, number] | null = null;
  if (park) {
    const [gx, gy] = park.gate, r = Math.hypot(gx, gy);
    // Where the line out to the Gate leaves the real old town (the map's bounds, full size).
    const edge = Math.min(...[[gx, gx > 0 ? maxX / k : minX / k], [gy, gy > 0 ? maxY / k : minY / k]].map(([d, b]) => (Math.abs(d) > 1e-6 ? (b / d) * r : Infinity)));
    const s = (r - (1 - k) * edge) / r;
    const dx = gx * s - gx, dy = gy * s - gy;
    gate = [gx + dx, gy + dy];
    parkShift = [dx, dy];
    // Clear of the map's own houses and roads east of the moat: a 40 m grid of what is taken.
    const CELL = 40, taken = new Set<string>();
    const mark = (p: number[]) => {
      for (let i = 0; i + 1 < p.length; i += 2) taken.add(`${Math.floor(p[i] / CELL)},${Math.floor(p[i + 1] / CELL)}`);
    };
    for (const b of world.buildings) if (outside(b.p[0], b.p[1], 0)) mark(b.p);
    for (const r of world.roads) {
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const n = Math.ceil(Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]) / (CELL / 2));
        for (let j = 0; j <= n; j++) mark([r.p[i] + ((r.p[i + 2] - r.p[i]) * j) / n, r.p[i + 1] + ((r.p[i + 3] - r.p[i + 1]) * j) / n]);
      }
    }
    const clear = (ring: [number, number][]) =>
      outside(ring[0][0], ring[0][1], 60) &&
      ring.every(([x, y]) => {
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (taken.has(`${Math.floor(x / CELL) + i},${Math.floor(y / CELL) + j}`)) return false;
        return true;
      });
    // The Gate reads as the tallest of its cluster from the old town (the user, 11-21; ISSUES B176). The towers west
    // of it are nearer the town, and the whole Park is drawn in closer than it stands, so a lower tower nearer by
    // overtopped it by a third (环球188, 282 m, 870 m nearer: really by a sixth). A tower within GATE_ROUND of the Gate
    // is held to the height that shows GATE_LEAD of the Gate's from the middle of the town; the others as they are.
    // (The Gate's roof, not its masts: 281.1 m with the Blender model, real since 12-15; the old drawing's 301.8.)
    const GATE_ROOF = park.models ? 281.1 : 301.8;
    const GATE_ROUND = 1500, GATE_LEAD = 0.92, gateFar = Math.hypot(gate[0], gate[1]);
    underGate = (x, y, h) => (Math.hypot(x - gate[0], y - gate[1]) > GATE_ROUND ? h : Math.min(h, (GATE_LEAD * GATE_ROOF * Math.hypot(x, y)) / gateFar));
    // The east bank's towers by name: the Park's building nearest each, of those 60 m and over, takes its real height.
    const named = new Map<number[], number>();
    const real = projector({ ...world, meta: { ...world.meta, scale: 1 } } as WorldData);
    for (const [lat, lon, h] of EAST_BANK) {
      const [tx, ty] = real(lat, lon);
      let best: number[] | null = null, bd = 110;
      for (const b of park.b) {
        if (b[1] < 60) continue;
        let x = 0, y = 0;
        for (let i = 4; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; }
        const d = Math.hypot(x / ((b.length - 4) / 2) - tx, y / ((b.length - 4) / 2) - ty);
        if (d < bd && !named.has(b)) { bd = d; best = b; }
      }
      if (best) named.set(best, h);
    }
    console.info(`[skyline] east bank towers named: ${named.size} of ${EAST_BANK.length}`);
    // The Blender towers (ISSUES B260) stand on their own footprints: the Park's boxes under them go.
    const models = park.models ?? null;
    const covered = models ? modelCover(models, park.gate) : () => false;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, kept = 0;
    for (const b of park.b) {
      const ring: [number, number][] = [];
      for (let i = 4; i + 1 < b.length; i += 2) ring.push([b[i] + dx, b[i + 1] + dy]);
      if (models) {
        let cx = 0, cy = 0;
        for (let i = 4; i + 1 < b.length; i += 2) { cx += b[i]; cy += b[i + 1]; }
        if (covered(cx / ((b.length - 4) / 2), cy / ((b.length - 4) / 2))) continue;
      }
      for (const [x, y] of ring) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (!clear(ring)) continue;
      if (named.has(b)) addBuilding(sb, ring, Kind.Glass, named.get(b)!, b[2], b[3]);
      else addBuilding(sb, ring, b[0], underGate(ring[0][0], ring[0][1], b[1]), b[2], b[3]);
      parkFeet.push([Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))]);
      kept++;
    }
    parkBox = [x0, y0, x1, y1];
    suzhouIfs(sb, park.ifsRing.reduce<[number, number][]>((a, v, i, all) => (i % 2 ? a : [...a, [v + dx, all[i + 1] + dy]]), []));
    if (models) {
      for (const m of models) {
        addModel(sb, m, gate, (x, y, h) => (m.key === 'gate' ? h : underGate(x, y, h)));
        // Its ground taken, so the generated outskirts keep off it as they keep off the Park's boxes.
        let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity;
        for (const part of m.parts) for (let k = 0; k < part.pos.length; k += 3) {
          const x = part.pos[k] + gate[0], y = -part.pos[k + 2] + gate[1];
          fx0 = Math.min(fx0, x); fy0 = Math.min(fy0, y); fx1 = Math.max(fx1, x); fy1 = Math.max(fy1, y);
        }
        parkFeet.push([fx0, fy0, fx1, fy1]);
      }
      modelled = true;
    }
    console.info(`[skyline] the Park: ${kept} of ${park.b.length} buildings, the Gate at (${gate[0].toFixed(1)}, ${gate[1].toFixed(1)})${models ? `, ${models.length} Blender towers` : ''}`);
  } else {
    const [ix, iy] = project(31.3241, 120.7128);
    sb.prism([[ix - 35, iy - 30], [ix + 35, iy - 30], [ix + 35, iy + 30], [ix - 35, iy + 30]], 0, 450, PALETTES[Kind.Glass][0], Kind.Glass, 450, 0.6);
  }
  if (!modelled) gateToTheEast(sb, gate[0], gate[1]);
  GATE_AT.value.set(gate[0], -gate[1]);

  // ----- Tiger Hill at its coordinates -----
  {
    const [x, y] = project(31.3381, 120.576);
    const from = sb.count;
    sb.geometry(tigerHill());
    sb.transform(from, new THREE.Matrix4().makeTranslation(x, 0, -y));
  }

  // ----- the New District's towers (B186), where they stand -----
  const west: [number, number, number, number][] = NEW_DISTRICT.map(([lat, lon, h, half]) => [...project(lat, lon), h, half] as [number, number, number, number]);
  west.forEach(([x, y, h, half], i) => {
    if (!outside(x, y, 120)) return;
    addBuilding(sb, [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half]], Kind.Glass, h, 0, 9001 + i * 13);
  });

  // ----- generated estates elsewhere -----
  const rand = mulberry32(20240917);
  const towers: { x: number; y: number; w: number; d: number; h: number; ang: number }[] = [];
  const inPark = (x: number, y: number, r: number) => !!parkBox && x > parkBox[0] - r && x < parkBox[2] + r && y > parkBox[1] - r && y < parkBox[3] + r;
  const free = (x: number, y: number, r: number) =>
    outside(x, y, 250 + r) && !inLake(x, y, r + 40) && !inPark(x, y, r + 60) && west.every((t) => Math.hypot(t[0] - x, t[1] - y) > r + t[3] + 60) && towers.every((t) => Math.hypot(t.x - x, t.y - y) > r + Math.max(t.w, t.d) / 2 + 6);
  const add = (x: number, y: number, w: number, d: number, h: number, ang: number) => {
    if (free(x, y, Math.max(w, d) / 2)) towers.push({ x, y, w, d, h, ang });
  };
  if (!park) {
    // Without the Park's data: towers round the Gate and IFS as before.
    const [ix, iy] = project(31.3241, 120.7128);
    for (const [cx, cy, n, lo, hi, spread] of [[gate[0] - 350 * k, gate[1] - 150 * k, 34, 90, 230, 650 * k], [ix + 250 * k, iy - 400 * k, 26, 80, 210, 700 * k]] as const) {
      for (let i = 0; i < n * 3 && i < 400; i++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread;
        const h = lo + (hi - lo) * rand() ** 1.6;
        const w = 28 + rand() * 22;
        add(cx + Math.cos(a) * r, cy + Math.sin(a) * r, w, w * (0.6 + rand() * 0.5), h, Math.round(rand() * 2) * 0.1);
      }
    }
  }
  // Residential estates (小区) of 18–33 storey slabs all round the old town.
  const reach = 8500 * k;
  for (let e = 0; e < 190; e++) {
    const a = rand() * Math.PI * 2;
    const r = 3000 * k + rand() ** 1.4 * (reach - 3000 * k);
    const cx = Math.cos(a) * r, cy = Math.sin(a) * r;
    if (!outside(cx, cy, 350)) continue;
    const cols = 2 + Math.floor(rand() * 4), rows = 2 + Math.floor(rand() * 3);
    const ang = (rand() - 0.5) * 0.5;
    const h = 55 + rand() * 45;
    const w = 32 + rand() * 20, d = 14 + rand() * 6;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const u = (i - (cols - 1) / 2) * (w + 22), v = (j - (rows - 1) / 2) * (d + 38);
        add(cx + u * Math.cos(ang) - v * Math.sin(ang), cy + u * Math.sin(ang) + v * Math.cos(ang), w, d, h * (0.85 + rand() * 0.3), ang);
      }
    }
  }
  towers.forEach((t, i) => {
    const c = Math.cos(t.ang), s = Math.sin(t.ang);
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [t.x + (u * t.w * c - v * t.d * s) / 2, t.y + (u * t.w * s + v * t.d * c) / 2] as [number, number]);
    addBuilding(sb, ring, Kind.Flats, t.h, 0, i * 7 + 3);
  });

  // ----- the town round the map, out to the estates -----
  const gb = new SkyBuilder();
  const lampHeads: number[] = [];
  // (The Gate and IFS with room round them.)
  const [ifx, ify] = park ? [park.ifsRing[0] + (gate[0] - park.gate[0]), park.ifsRing[1] + (gate[1] - park.gate[1])] : project(31.3241, 120.7128);
  parkFeet.push([gate[0] - 110, gate[1] - 110, gate[0] + 110, gate[1] + 110], [ifx - 90, ify - 90, ifx + 90, ify + 90]);
  const standing = [...parkFeet, ...towers.map((t) => {
    const r = Math.max(t.w, t.d) / 2;
    return [t.x - r, t.y - r, t.x + r, t.y + r] as [number, number, number, number];
  })];
  const built = outskirts(sb, gb, world, standing, (x, y) => inLake(x, y, 40), project, lampHeads);
  if (park?.ground && parkShift) parkGround(gb, park.ground, parkShift, outside, lampHeads, built);

  // The searchlights from the tallest lakeside towers' tops (ISSUES B175): the Gate's two, IFS, the three tallest others.
  const beamFeet: [number, number, number][] = [[gate[0] - 28, modelled ? 278 : 296, gate[1] - 10], [gate[0] + 28, modelled ? 278 : 296, gate[1] + 10], [ifx, 440, ify]];
  if (park) {
    const dx = gate[0] - park.gate[0], dy = gate[1] - park.gate[1];
    const tall = park.b.filter((b) => b[0] === 0 && b[1] > 150).sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (const b of tall) {
      let x = 0, y = 0;
      for (let i = 4; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; }
      const n = (b.length - 4) / 2;
      beamFeet.push([x / n + dx, underGate(x / n + dx, y / n + dy, b[1]), y / n + dy]);
    }
  }
  // (The New District's three had searchlights too (B186) till 12-15: none in its night photos, and the user took them off.)
  group.add(searchlights(beamFeet));

  const mesh = new THREE.Mesh(sb.build(), skylineMaterial(haze));
  mesh.name = 'skyline-towers';
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
  // Its streets and courtyards lie on the plain: pulled forward in depth so they don't flicker with it far off.
  const groundMaterial = skylineMaterial(haze);
  groundMaterial.polygonOffset = true;
  groundMaterial.polygonOffsetFactor = -2;
  groundMaterial.polygonOffsetUnits = -8;
  const ground = new THREE.Mesh(gb.build(), groundMaterial);
  ground.name = 'skyline-ground';
  ground.matrixAutoUpdate = false;
  group.add(ground);
  // (A wedge of the ring at a time, ISSUES F24: as one mesh all round the town its million triangles were drawn every
  // frame, the three quarters behind and beside the camera among them.)
  for (const whole of [mesh, ground]) splitMesh(whole, polarCell(16, [2600, 5200]));
  if (lampHeads.length) group.add(parkLamps(lampHeads));
  // The Gate's own name, for the checks and the regression shots (ISSUES B6).
  const marker = new THREE.Object3D();
  marker.name = '东方之门';
  marker.position.set(gate[0], 0, -gate[1]);
  marker.updateMatrix();
  group.add(marker);
  console.info(`[skyline] ${towers.length} generated towers, ${sb.count} vertices`);
  return group;
}
