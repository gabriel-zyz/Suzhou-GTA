import * as THREE from 'three';
import { NIGHT, WINDOWS } from './night';
import { FOG, MIST, RAIN } from './weather';
import type { WorldData } from './types';

// Beyond the old town: the towers of Suzhou Industrial Park round Jinji Lake (金鸡湖) with the Gate
// to the East (东方之门) and Suzhou IFS (苏州国际金融中心), Tiger Hill (虎丘) and its leaning pagoda
// to the north-west, and a band of high-rise estates all round, as the skyline seen from the streets.
// The Park is every building OpenStreetMap has there (public/data/skyline.json, scripts/fetch-skyline.mjs,
// ISSUES B73), at its real size and spacing; elsewhere the estates are generated, like the infill
// houses. All of it is far past the city fog, so it fades with its own, lighter haze.

/** The Park's buildings (scripts/fetch-skyline.mjs): real local metres, x east, y north. */
export interface SkylineData {
  gate: [number, number];
  ifs: [number, number];
  ifsRing: number[];
  /** Each: kind, height, min height, seed, then the ring's x, y pairs (counter-clockwise). */
  b: number[][];
}

/** The Park's buildings, or null when the file is missing (the generated estates stand in). */
export async function loadSkylineData(): Promise<SkylineData | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/skyline.json`);
    return res.ok ? ((await res.json()) as SkylineData) : null;
  } catch {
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
}

/** Base colours per facade, picked by each building's seed: the Park's blue-grey and silver glass, beige stone, pale flats. */
const PALETTES: Record<number, THREE.Color[]> = {
  [Kind.Glass]: ['#8ea3b3', '#7d93a4', '#9fb1be', '#6f8597', '#a7b6c0', '#88a0ad', '#b0bcc4', '#7b8f9c'].map((c) => new THREE.Color(c)),
  [Kind.Stone]: ['#d6cbb8', '#cfc6b6', '#e0d8c8', '#c8bfae'].map((c) => new THREE.Color(c)),
  [Kind.Flats]: ['#ece7dc', '#e4dccd', '#f0ece4', '#ddd6ca', '#e6ddd0', '#d9d4cc', '#e8e0d2', '#d8c9b4', '#cfc8bd'].map((c) => new THREE.Color(c)),
  [Kind.Low]: ['#d8d4cc', '#cfcac2', '#c9c6c0', '#e0dcd4'].map((c) => new THREE.Color(c)),
};

/** Collects the skyline into one mesh: position, normal, colour, distance along the wall (u) and facade kind with the building's top. */
class SkyBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly wall: number[] = [];
  readonly info: number[] = [];
  readonly index: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  vertex(x: number, y: number, z: number, n: THREE.Vector3, c: THREE.Color, u: number, kind: number, top: number): number {
    this.pos.push(x, y, z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c.r, c.g, c.b);
    this.wall.push(u);
    this.info.push(kind, top);
    return this.count - 1;
  }

  /** A quad a b c d (scene coordinates), wound to face `n`, with u at each corner. */
  quad(a: number[], b: number[], c: number[], d: number[], n: THREE.Vector3, color: THREE.Color, us: number[], kind: number, top: number): void {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const i = [a, b, c, d].map((p, k) => this.vertex(p[0], p[1], p[2], n, color, us[k], kind, top));
    if (ab.cross(ac).dot(n) >= 0) this.index.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    else this.index.push(i[0], i[2], i[1], i[0], i[3], i[2]);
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
  prism(ring: [number, number][], h0: number, h1: number, color: THREE.Color, kind: number, top: number, shrink = 1, u0 = 0): void {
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
    this.roof(upper, h1, color, kind, top);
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
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    g.computeBoundingSphere();
    return g;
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
    shader.uniforms.uFogW = FOG;
    shader.uniforms.uRainW = RAIN;
    shader.uniforms.uMistW = MIST;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aWall;
        attribute vec2 aInfo;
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
        vInfo = aInfo;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uHaze;
        uniform vec3 uSkyRef;
        uniform float uNight;
        uniform float uWindows;
        uniform float uFogW;
        uniform float uRainW;
        uniform float uMistW;
        varying vec3 vSkyWorld;
        varying vec3 vSkyN;
        varying vec2 vFacade;
        varying vec2 vInfo;
        // 1 over the middle 'on' share of each period, antialiased; its average where the period
        // is under a few pixels (fw: metres per pixel).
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
        if (onWall < 0.5) {
          diffuseColor.rgb *= kind < 4.5 ? 0.72 : 1.0;
        } else if (kind < 0.5 || (kind > 3.5 && kind < 4.5)) {
          // Curtain walls: mullions (lighter) and spandrels at every floor (darker); the Gate's finer and brighter.
          bool gate = kind > 3.5;
          float mull = pulse(vFacade.x, gate ? 1.2 : 1.5, gate ? 0.16 : 0.1, fw.x);
          float span = pulse(vFacade.y + 1.0, gate ? 4.0 : 4.2, gate ? 0.12 : 0.24, fw.y);
          diffuseColor.rgb *= 1.0 - 0.22 * span;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.91), mull * (gate ? 0.55 : 0.35));
          mirror = gate ? 0.32 : 0.3;
          cell = floor(vec2(vFacade.x / 4.5, (vFacade.y + 1.0) / 4.2));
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
          float win = pulse(vFacade.x, 3.6, 0.46, fw.x) * pulse(vFacade.y - 1.2, 3.0, 0.45, fw.y) * rows;
          float slab = pulse(vFacade.y - 0.2, 3.0, 0.1, fw.y) * rows;
          diffuseColor.rgb *= 1.0 - 0.1 * slab;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.33, 0.38, 0.42), win * 0.75);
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
        float litHash = fract(sin(dot(vec3(cell, top), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        float lit = pane * onWall * step(litHash, uWindows) * uNight;
        vec3 lamp = fract(litHash * 7.13) < 0.6 ? vec3(1.0, 0.82, 0.55) : vec3(0.85, 0.92, 1.0);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 toEye = normalize(cameraPosition - vSkyWorld);
        // Glass mirrors the sky, more so seen at a slant.
        float fres = pow(1.0 - max(dot(normalize(vSkyN), toEye), 0.0), 2.0);
        // (At night there is no bright sky in it.)
        outgoingLight = mix(outgoingLight, uSkyRef * (1.0 - 0.9 * uNight), mirror * (0.45 + 0.55 * fres));
        outgoingLight += lamp * lit * 0.75;
        float skyDist = length(vSkyWorld - cameraPosition);
        // Distance haze, thickened near the ground so the bases melt into the fogged plain.
        float skyHaze = max(1.0 - exp(-skyDist / 4500.0), 0.9 * (1.0 - smoothstep(0.0, 90.0, vSkyWorld.y)) * smoothstep(1500.0, 3500.0, skyDist));
        // Rain and fog hide the far towers (world/weather.ts).
        // The morning mist hides the towers as it does the far streets (ISSUES B86).
        skyHaze = max(skyHaze, max(max(uFogW, uRainW * 0.75), min(1.0, uMistW * 1.4)));
        outgoingLight = mix(outgoingLight, uHaze, skyHaze);
        #include <opaque_fragment>`,
      );
  };
  return material;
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
 * a tall arch. Face-on it is a flat-topped block 160 m wide with straight, upright sides, the arch
 * 64 m wide at the ground and rounding to a point; side-on it is a slab about 55 m thick that
 * narrows from some 120 m up to a rounded tip, like a pen nib. The arch runs through it some 10°
 * north of east (its footprint on OpenStreetMap), down the axis of the lakeside business district.
 * Silver glass all over with fine upright mullions (the shader's Gate facade), the arch's soffit a
 * shade darker. Built about its foot, then moved to (x, y).
 */
function gateToTheEast(sb: SkyBuilder, x: number, y: number): void {
  const H = 301.8, W = 80, APEX = 236, ARCH = 32, T = 27.5, TAPER = 120;
  // Half-width of the arch at height h (0 above its apex), and half the thickness.
  const arch = (h: number) => (h >= APEX ? 0 : ARCH * Math.sqrt(1 - (h / APEX) ** 1.6));
  const thick = (h: number) => (h <= TAPER ? T : Math.max(3, T * Math.sqrt(1 - ((h - TAPER) / (H - TAPER + 6)) ** 2)));
  // Heights of the rows: closer together where the arch closes and where the slab rounds off.
  const rows: number[] = [];
  for (let h = 0; h < APEX - 30; h += 12) rows.push(h);
  for (let h = APEX - 30; h < APEX; h += 4) rows.push(h);
  for (let h = APEX; h < H; h += 6) rows.push(h);
  rows.push(H);
  const glass = new THREE.Color('#9eb0bf'), soffit = new THREE.Color('#788a99'), edge = new THREE.Color('#c3cfd8');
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
    sb.prism(ring.map(([x, y]) => [cx + (x - cx) * 0.3, cy + (y - cy) * 0.3]), h, h + 4, color, Kind.Low, h + 4);
  }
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
  if (park) {
    const [gx, gy] = park.gate, r = Math.hypot(gx, gy);
    // Where the line out to the Gate leaves the real old town (the map's bounds, full size).
    const edge = Math.min(...[[gx, gx > 0 ? maxX / k : minX / k], [gy, gy > 0 ? maxY / k : minY / k]].map(([d, b]) => (Math.abs(d) > 1e-6 ? (b / d) * r : Infinity)));
    const s = (r - (1 - k) * edge) / r;
    const dx = gx * s - gx, dy = gy * s - gy;
    gate = [gx + dx, gy + dy];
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
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, kept = 0;
    for (const b of park.b) {
      const ring: [number, number][] = [];
      for (let i = 4; i + 1 < b.length; i += 2) ring.push([b[i] + dx, b[i + 1] + dy]);
      for (const [x, y] of ring) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (!clear(ring)) continue;
      addBuilding(sb, ring, b[0], b[1], b[2], b[3]);
      kept++;
    }
    parkBox = [x0, y0, x1, y1];
    suzhouIfs(sb, park.ifsRing.reduce<[number, number][]>((a, v, i, all) => (i % 2 ? a : [...a, [v + dx, all[i + 1] + dy]]), []));
    console.info(`[skyline] the Park: ${kept} of ${park.b.length} buildings, the Gate at (${gate[0].toFixed(1)}, ${gate[1].toFixed(1)})`);
  } else {
    const [ix, iy] = project(31.3241, 120.7128);
    sb.prism([[ix - 35, iy - 30], [ix + 35, iy - 30], [ix + 35, iy + 30], [ix - 35, iy + 30]], 0, 450, PALETTES[Kind.Glass][0], Kind.Glass, 450, 0.6);
  }
  gateToTheEast(sb, gate[0], gate[1]);

  // ----- Tiger Hill at its coordinates -----
  {
    const [x, y] = project(31.3381, 120.576);
    const from = sb.count;
    sb.geometry(tigerHill());
    sb.transform(from, new THREE.Matrix4().makeTranslation(x, 0, -y));
  }

  // ----- generated estates elsewhere -----
  const rand = mulberry32(20240917);
  const towers: { x: number; y: number; w: number; d: number; h: number; ang: number }[] = [];
  const inPark = (x: number, y: number, r: number) => !!parkBox && x > parkBox[0] - r && x < parkBox[2] + r && y > parkBox[1] - r && y < parkBox[3] + r;
  const free = (x: number, y: number, r: number) =>
    outside(x, y, 250 + r) && !inLake(x, y, r + 40) && !inPark(x, y, r + 60) && towers.every((t) => Math.hypot(t.x - x, t.y - y) > r + Math.max(t.w, t.d) / 2 + 6);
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

  const mesh = new THREE.Mesh(sb.build(), skylineMaterial(haze));
  mesh.name = 'skyline-towers';
  mesh.matrixAutoUpdate = false;
  group.add(mesh);
  // The Gate's own name, for the checks and the regression shots (ISSUES B6).
  const marker = new THREE.Object3D();
  marker.name = '东方之门';
  marker.position.set(gate[0], 0, -gate[1]);
  marker.updateMatrix();
  group.add(marker);
  console.info(`[skyline] ${towers.length} generated towers, ${sb.count} vertices`);
  return group;
}
