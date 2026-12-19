import * as THREE from 'three';
import type { Overhead } from './overhead';
import type { WorldData } from './types';

// Where the rain can't fall (ISSUES B82): under the roofs and their eaves, under the bridges, through the
// 乐桥 cutting and the city gates' gateways. A height map round the camera, half a metre to a texel: below
// it the rain streaks (rain.ts) aren't drawn. Built again as the camera moves on.

/** Texels across, and metres to a texel: 48 m round the camera, over the rain's 36 m box. */
const N = 96, CELL = 0.5;
/** Buildings are found by this grid (m). */
const GRID = 32;
/** How far the eaves reach out past the walls (texels), and as high as they come down to (m). */
const EAVE = 1, EAVE_H = 3.2;
/** Built again when the camera is this far from the middle of the map (m). */
const MOVE = 5;
/** No cover. */
const OPEN = -1e4;

export class RainCover {
  readonly texture: THREE.DataTexture;
  /** The map's corner (map x, y) and metres per texel, texels across: for the shader. */
  readonly origin = new THREE.Vector4(0, 0, CELL, N);
  private readonly data = new Float32Array(N * N);
  private readonly roofs = new Float32Array(N * N);
  private readonly grid = new Map<number, number[]>();
  private cx = Infinity;
  private cy = Infinity;
  private readonly xs: number[] = [];
  private readonly canopies: {x:number;y:number;sn:number;cs:number;w:number;d:number;h:number}[]=[];

  shelter(x:number,y:number,yaw:number,width:number,depth:number,h:number) {
    this.canopies.push({x,y,sn:Math.sin(yaw),cs:Math.cos(yaw),w:width/2,d:depth/2,h});
    this.cx=Infinity;
  }

  constructor(private readonly world: WorldData, private readonly overhead: Overhead | null) {
    this.texture = new THREE.DataTexture(this.data, N, N, THREE.RedFormat, THREE.FloatType);
    this.texture.magFilter = this.texture.minFilter = THREE.NearestFilter;
    this.texture.needsUpdate = true;
    world.buildings.forEach((b, i) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k + 1 < b.p.length; k += 2) {
        x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]);
        y0 = Math.min(y0, b.p[k + 1]); y1 = Math.max(y1, b.p[k + 1]);
      }
      for (let gx = Math.floor(x0 / GRID); gx <= Math.floor(x1 / GRID); gx++)
        for (let gy = Math.floor(y0 / GRID); gy <= Math.floor(y1 / GRID); gy++) {
          const k = gx * 100003 + gy;
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(i);
        }
    });
    this.data.fill(OPEN);
  }

  /** The cover's height at a map point (for checks); OPEN beyond the map. */
  heightAt(x: number, y: number): number {
    const i = Math.floor((x - this.origin.x) / CELL), j = Math.floor((y - this.origin.y) / CELL);
    return i < 0 || j < 0 || i >= N || j >= N ? OPEN : this.data[j * N + i];
  }

  /** Builds the map again if the camera (three.js position) has moved on. */
  update(eye: THREE.Vector3, force = false): void {
    const ex = eye.x, ey = -eye.z;
    if (!force && Math.hypot(ex - this.cx, ey - this.cy) < MOVE) return;
    this.cx = ex;
    this.cy = ey;
    const x0 = Math.floor(ex / CELL) * CELL - (N / 2) * CELL, y0 = Math.floor(ey / CELL) * CELL - (N / 2) * CELL;
    this.origin.set(x0, y0, CELL, N);
    const roofs = this.roofs;
    roofs.fill(OPEN);
    // The buildings: each filled scanline by scanline (even-odd, so a courtyard stays open), at its height.
    const seen = new Set<number>();
    for (let gx = Math.floor(x0 / GRID); gx <= Math.floor((x0 + N * CELL) / GRID); gx++)
      for (let gy = Math.floor(y0 / GRID); gy <= Math.floor((y0 + N * CELL) / GRID); gy++) {
        for (const bi of this.grid.get(gx * 100003 + gy) ?? []) {
          if (seen.has(bi)) continue;
          seen.add(bi);
          const b = this.world.buildings[bi];
          const rings = [b.p, ...(b.hl ?? [])];
          for (let j = 0; j < N; j++) {
            const y = y0 + (j + 0.5) * CELL;
            const xs = this.xs;
            xs.length = 0;
            for (const r of rings) {
              const n = r.length;
              for (let k = 0; k < n; k += 2) {
                const ax = r[k], ay = r[k + 1], bx = r[(k + 2) % n], by = r[(k + 3) % n];
                if ((ay > y) !== (by > y)) xs.push(ax + ((bx - ax) * (y - ay)) / (by - ay));
              }
            }
            if (xs.length < 2) continue;
            xs.sort((a, c) => a - c);
            for (let k = 0; k + 1 < xs.length; k += 2) {
              const i0 = Math.max(0, Math.ceil((xs[k] - x0) / CELL - 0.5)), i1 = Math.min(N - 1, Math.floor((xs[k + 1] - x0) / CELL - 0.5));
              for (let i = i0; i <= i1; i++) roofs[j * N + i] = Math.max(roofs[j * N + i], b.h);
            }
          }
        }
      }
    // Standalone structures are outside the generated building polygons.
    // Rasterise only their rotated rectangles that intersect this 48 m tile.
    for(const {x,y,sn,cs,w,d,h} of this.canopies){
      const a=Math.abs(cs)*w+Math.abs(sn)*d,b=Math.abs(cs)*d+Math.abs(sn)*w;
      if(Math.abs(x-ex)>a+N*CELL/2+CELL||Math.abs(y-ey)>b+N*CELL/2+CELL)continue;
      const u=Math.max(0,Math.floor((x-a-x0)/CELL)),v=Math.min(N,Math.ceil((x+a-x0)/CELL));
      const t=Math.max(0,Math.floor((y-b-y0)/CELL)),q=Math.min(N,Math.ceil((y+b-y0)/CELL));
      for(let j=t;j<q;j++)for(let i=u;i<v;i++){
        const dx=x0+(i+.5)*CELL-x,dy=y0+(j+.5)*CELL-y;
        if(Math.abs(dx*cs+dy*sn)<=w&&Math.abs(dy*cs-dx*sn)<=d)
          roofs[j*N+i]=Math.max(roofs[j*N+i],h);
      }
    }
    // The eaves: a texel out from every wall, down to the eaves' height.
    const out = this.data;
    out.set(roofs);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (roofs[j * N + i] > OPEN) continue;
        let h = OPEN;
        for (let dj = -EAVE; dj <= EAVE; dj++)
          for (let di = -EAVE; di <= EAVE; di++) {
            const a = i + di, c = j + dj;
            if (a >= 0 && c >= 0 && a < N && c < N && roofs[c * N + a] > OPEN) h = Math.max(h, Math.min(roofs[c * N + a], EAVE_H));
          }
        out[j * N + i] = h;
      }
    // Bridges, the 乐桥 cutting, the gateways.
    const o = this.overhead;
    if (o && o.near(ex, ey, (N / 2) * CELL * 1.5))
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++) {
          const x = x0 + (i + 0.5) * CELL, y = y0 + (j + 0.5) * CELL;
          if (!o.near(x, y, 0)) continue;
          const t = o.coverTop(x, y);
          if (t > out[j * N + i]) out[j * N + i] = t;
        }
    this.texture.needsUpdate = true;
    this.version++;
  }

  /** Counts the rebuilds of the map (rain.ts EaveDrips builds its drips again on a new one). */
  version = 0;

  /**
   * Where the eaves let the rain drip off (B271 ⑩): each eave cell (covered by the eaves' reach, not under a roof
   * itself and not under a bridge or gateway), as map x, y at its middle pushed a quarter metre out from the roof,
   * and the roof's height there; every other such cell. Flat triples.
   */
  eaveEdges(): number[] {
    const out: number[] = [];
    const { x: x0, y: y0 } = this.origin;
    for (let j = 1; j < N - 1; j++)
      for (let i = 1; i < N - 1; i++) {
        const at = j * N + i;
        if (this.roofs[at] > OPEN || this.data[at] <= OPEN || this.data[at] > EAVE_H + 0.01 || ((i + j) & 1)) continue;
        // The roof next to it (the nearest of the four sides), and away from it.
        let dx = 0, dy = 0, h = OPEN;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r = this.roofs[(j + dj) * N + i + di];
          if (r > h) { h = r; dx = -di; dy = -dj; }
        }
        if (h <= OPEN) continue;
        out.push(x0 + (i + 0.5 + dx * 0.25) * CELL, y0 + (j + 0.5 + dy * 0.25) * CELL, h);
      }
    return out;
  }
}
