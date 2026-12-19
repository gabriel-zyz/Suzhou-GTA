import * as THREE from 'three';
import type { BuildingData, WorldData } from './types';
import { LAMPS } from './night';
import { WIND_GLSL, WIND_ON, windUniforms } from './wind';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// What the landmark fronts drawn over a house share (daoxiang.ts, guanqianTileShop.ts): the house's front on its street,
// and boxes and panels in that front's frame (u along it left to right as one faces it, v out from the wall, z up).

export interface Front {
  /** Length along the street (m). */
  L: number;
  /** The pavement's height at the front. */
  g0: number;
  /** Map point (x, y, height) at u, v, z. */
  P: (u: number, v: number, z: number) => number[];
}

/** The house's edge nearest the street's line whose outside faces it, u running left to right as one faces it. */
export function streetFront(world: WorldData, b: BuildingData, street: string, heightAt: (x: number, y: number) => number): Front | null {
  const id = world.names.indexOf(street);
  const roads = world.roads.filter((r) => id >= 0 && r.n === id);
  const near = (x: number, y: number) => {
    let best = { d: Infinity, x, y };
    for (const r of roads) for (let k = 0; k + 3 < r.p.length; k += 2) {
      const ax = r.p[k], ay = r.p[k + 1], dx = r.p[k + 2] - ax, dy = r.p[k + 3] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / l2, 0), 1);
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d < best.d) best = { d, x: ax + dx * t, y: ay + dy * t };
    }
    return best;
  };
  const p = b.p, n = p.length / 2, at = (i: number) => [p[2 * (i % n)], p[2 * (i % n) + 1]];
  let area = 0;
  for (let i = 0; i < n; i++) { const [ax, ay] = at(i), [bx, by] = at(i + 1); area += ax * by - bx * ay; }
  const sgn = area > 0 ? 1 : -1;
  let edge = -1, bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = at(i), [bx, by] = at(i + 1), mx = (ax + bx) / 2, my = (ay + by) / 2, L = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (sgn * (by - ay)) / L, ny = (-sgn * (bx - ax)) / L, q = near(mx, my);
    if ((q.x - mx) * nx + (q.y - my) * ny > 0 && q.d < bestD) { bestD = q.d; edge = i; }
  }
  if (edge < 0) return null;
  let [ax, ay] = at(edge), [bx, by] = at(edge + 1);
  const L = Math.hypot(bx - ax, by - ay);
  let tx = (bx - ax) / L, ty = (by - ay) / L;
  const nx = sgn * ty, ny = -sgn * tx;
  if (tx * -ny + ty * nx < 0) { [ax, ay, bx, by] = [bx, by, ax, ay]; tx = -tx; ty = -ty; }
  const g0 = Math.min(heightAt(ax, ay), heightAt(bx, by));
  return { L, g0, P: (u, v, z) => [ax + tx * u + nx * v, ay + ty * u + ny * v, g0 + z] };
}

/** Solid boxes and panels by colour, in a front's frame, made into meshes at the end. */
export class FrontBuilder {
  private readonly bufs = new Map<string, number[]>();
  constructor(private readonly f: Front) {}

  quad(c: string, a: number[], b: number[], cc: number[], d: number[]): void {
    let out = this.bufs.get(c);
    if (!out) this.bufs.set(c, (out = []));
    for (const p of [a, b, cc, a, cc, d]) out.push(p[0], p[2], -p[1]);
  }

  /** A box: u across, v out from the wall, z up; all faces but the back. */
  box(c: string, u0: number, u1: number, v0: number, v1: number, z0: number, z1: number): void {
    const P = this.f.P;
    this.quad(c, P(u0, v1, z0), P(u1, v1, z0), P(u1, v1, z1), P(u0, v1, z1));
    this.quad(c, P(u0, v0, z1), P(u0, v1, z1), P(u1, v1, z1), P(u1, v0, z1));
    this.quad(c, P(u0, v0, z0), P(u1, v0, z0), P(u1, v1, z0), P(u0, v1, z0));
    this.quad(c, P(u0, v0, z0), P(u0, v1, z0), P(u0, v1, z1), P(u0, v0, z1));
    this.quad(c, P(u1, v1, z0), P(u1, v0, z0), P(u1, v0, z1), P(u1, v1, z1));
  }

  /** A panel facing out at v. */
  face(c: string, u0: number, u1: number, v: number, z0: number, z1: number): void {
    const P = this.f.P;
    this.quad(c, P(u0, v, z0), P(u1, v, z0), P(u1, v, z1), P(u0, v, z1));
  }

  /** Walls to bump into, [x0, y0, x1, y1, top] each (WallCollider.addSolid): what stands proud of the house at foot height. */
  readonly colliders: number[] = [];

  /** A solid footprint in the front's frame, `top` high: its four sides into the colliders. */
  solid(u0: number, u1: number, v0: number, v1: number, top: number): void {
    const c = [this.f.P(u0, v0, 0), this.f.P(u1, v0, 0), this.f.P(u1, v1, 0), this.f.P(u0, v1, 0)];
    for (let k = 0; k < 4; k++) this.colliders.push(c[k][0], c[k][1], c[(k + 1) % 4][0], c[(k + 1) % 4][1], top);
  }

  meshes(group: THREE.Group): void {
    group.userData.colliders = this.colliders;
    for (const [c, pos] of this.bufs) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color(c), side: THREE.DoubleSide }));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

/** Textured panels facing out (uv 0–1 each unless given), as one mesh. */
export function panels(f: Front, list: { u0: number; u1: number; v: number; z0: number; z1: number; uv?: [number, number, number, number] }[], material: THREE.Material): THREE.Mesh {
  const pos: number[] = [], uv: number[] = [];
  for (const q of list) {
    for (const p of [f.P(q.u0, q.v, q.z0), f.P(q.u1, q.v, q.z0), f.P(q.u1, q.v, q.z1), f.P(q.u0, q.v, q.z0), f.P(q.u1, q.v, q.z1), f.P(q.u0, q.v, q.z1)]) pos.push(p[0], p[2], -p[1]);
    const [a, b, c, d] = q.uv ?? [0, 0, 1, 1];
    uv.push(a, b, c, b, c, d, a, b, c, d, a, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

/** A material whose emissive glow comes on with the street lamps (lit windows after dark). */
export function lampLit(m: THREE.MeshLambertMaterial, key: string): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLamps = LAMPS;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uLamps;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * uLamps;');
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/**
 * The red lanterns lit after dark (B238; pj_commons_11, _45, _47): a shell a hair outside each shopfront lantern's globe
 * (shopfronts.ts drawProp 'lantern', drawn in the shop's kit, where only the room light's 0.38 reaches it and it stayed
 * a dull red at night), in the same red by day and glowing warm red with the street lamps.
 */
export function buildLanternGlow(spots: readonly number[]): THREE.InstancedMesh {
  let geo: THREE.BufferGeometry;
  if (LANTERN_SWAY) {
    // (Swinging, the shell is the whole globe: a drum turned on a lathe, 0.17 m at its waist and drawn in to the gilt
    // caps' 0.1 m top and bottom (pj_commons_11, _45: the round-bellied 红灯笼), closed at both ends, 12 sides.)
    const prof: THREE.Vector2[] = [new THREE.Vector2(0, -0.175)];
    for (let i = 0; i <= 8; i++) {
      const y = -0.17 + (0.34 * i) / 8, e = Math.sqrt(Math.max(0, 1 - (y / 0.17) ** 2));
      prof.push(new THREE.Vector2(0.098 + 0.074 * Math.pow(e, 0.8), y));
    }
    prof.push(new THREE.Vector2(0, 0.175));
    geo = new THREE.LatheGeometry(prof, 12);
  } else {
    const top = new THREE.CylinderGeometry(0.168, 0.168, 0.17, 10, 1, true).translate(0, 0.085, 0);
    const bottom = new THREE.CylinderGeometry(0.106, 0.106, 0.17, 10, 1, true).translate(0, -0.085, 0);
    geo = mergeGeometries([top, bottom])!;
  }
  const m = lampLit(new THREE.MeshLambertMaterial({ color: new THREE.Color(0xd12a1e), emissive: new THREE.Color('#ff4a24'), emissiveIntensity: 1.25 }), 'lantern-glow');
  if (LANTERN_SWAY) swaying(m);
  const n = spots.length / 3, mesh = new THREE.InstancedMesh(geo, m, Math.max(1, n));
  if (LANTERN_SWAY) {
    // (Swinging, the shell is the lantern's globe (buildLanternCaps has only the caps): its shadow, swinging the same.)
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.customProgramCacheKey = () => 'lantern-glow-depth';
    swaying(depth);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = true;
  }
  const mat = new THREE.Matrix4();
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, mat.makeTranslation(spots[i * 3], spots[i * 3 + 2], -spots[i * 3 + 1]));
  mesh.count = n;
  mesh.computeBoundingSphere();
  mesh.name = 'lanternGlow';
  return mesh;
}

/**
 * The shopfront lanterns swing in the wind (B273; ISSUES confirmed #49「灯笼……是僵的」): each hangs on its cord from the
 * eave or its bracket, a pendulum of about 0.45 m (a period of 1.3 s), so it leans away from the wind by the gust of a
 * moment ago and rings about that at its own period and a little across, the more the gustier; swinging out it rises
 * (the cord's length). `?rlantern=0`: hung still, drawn in the shop's kit as before. Only near (the cull's 60 m; past
 * that a few centimetres are under a pixel), so the vertex work is the near lanterns'.
 */
export const LANTERN_SWAY = WIND_ON !== 0 && (typeof location === 'undefined' || new URLSearchParams(location.search).get('rlantern') !== '0');
/** The cord's top above the globe's waist (drawProp 'lantern': the globe's top 0.23 m up, the cord 0.25 m over it). */
const PIVOT = 0.48;
function swaying(m: THREE.Material): void {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, r) => {
    before.call(m, shader, r);
    Object.assign(shader.uniforms, windUniforms());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WIND_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if ( uWindOn > 0.0 ) {
          vec3 foot = ( modelMatrix * instanceMatrix )[3].xyz;
          float near = 1.0 - smoothstep( 45.0, 60.0, distance( foot, uWindEye ) );
          if ( near > 0.0 ) {
            float seed = fract( sin( dot( foot.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.283;
            float gL = windGust( foot.xz, uWindTravel - 4.0 ), gN = windGust( foot.xz, uWindTravel );
            vec2 across = vec2( -uWindDir.y, uWindDir.x );
            // Lean (radians) downwind and its ringing; a little across.
            float lean = 0.09 * gL + ( 0.04 + 0.06 * gN ) * sin( uWindT * 4.83 + seed );
            float side = ( 0.02 + 0.035 * gN ) * sin( uWindT * 4.1 + seed * 1.7 );
            vec2 ang = ( uWindDir * lean + across * side ) * near * uWindOn;
            float below = ${PIVOT.toFixed(2)} - transformed.y;
            transformed.xz += ang * below;
            transformed.y += 0.5 * dot( ang, ang ) * below;
          }
        }`);
  };
  m.customProgramCacheKey = () => key + '-sway';
}

/** The swinging lanterns' gilt caps, tassel and cord (drawn in the shop's kit when they hang still), as the glow's shell. */
export function buildLanternCaps(spots: readonly number[]): THREE.InstancedMesh {
  const cyl = (r: number, y0: number, y1: number, sides: number, hex: number, rLow = r) => {
    const g = new THREE.CylinderGeometry(r, rLow, y1 - y0, sides).translate(0, (y0 + y1) / 2, 0);
    const c = new THREE.Color(hex), n = g.getAttribute('position').count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const GOLD = 0xd6a72b;
  // (The globe is the glow's shell, which swings the same; only the caps, tassel and cord here, the fewer sides the better.
  // The tassel a knot and a fringe flaring out below it (B273 review), not a stick.)
  const geo = mergeGeometries([cyl(0.1, 0.17, 0.23, 6, GOLD), cyl(0.09, -0.22, -0.17, 6, GOLD), cyl(0.012, -0.25, -0.22, 6, GOLD), cyl(0.01, -0.42, -0.25, 6, 0xe2b43c, 0.038), cyl(0.012, 0.21, PIVOT, 3, 0x2a2a2a)])!;
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.customProgramCacheKey = () => 'lantern-caps';
  swaying(m);
  const n = spots.length / 3, mesh = new THREE.InstancedMesh(geo, m, Math.max(1, n));
  const mat = new THREE.Matrix4();
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, mat.makeTranslation(spots[i * 3], spots[i * 3 + 2], -spots[i * 3 + 1]));
  mesh.count = n;
  mesh.castShadow = true;
  // (Its shadow swings with it.)
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.customProgramCacheKey = () => 'lantern-caps-depth';
  swaying(depth);
  mesh.customDepthMaterial = depth;
  mesh.computeBoundingSphere();
  mesh.name = 'lanternCaps';
  return mesh;
}

/** Glyphs side by side on clear, one to a cell. */
export function glyphAtlas(chars: string[], color: string, weight: string, family: string): THREE.CanvasTexture {
  const cell = 128, cv = document.createElement('canvas');
  cv.width = cell * chars.length; cv.height = cell;
  const g = cv.getContext('2d')!;
  g.fillStyle = color;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `${weight} ${cell * 0.84}px ${family}`;
  chars.forEach((ch, k) => g.fillText(ch, cell * (k + 0.5), cell * 0.54));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
