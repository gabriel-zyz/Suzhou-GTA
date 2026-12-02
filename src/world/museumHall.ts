// 苏州博物馆中央大厅（门厅）走得进去 (ISSUES B203, 用户 12-01): the lobby of 中央大厅 and the terrace behind it over
// the main courtyard pond, for walking in from 东北街 through the gate, across the forecourt, in by the glass doors
// either side of the round door, through the lobby and out by the back doors onto the terrace.
//
// Photographs (data/cache/pano/sb_commons_*): _31 the front (glass doors either side of the grey round door), _15 the
// lobby from inside looking north (dark tiled floor, white walls, the triangle of glass high over the back glass wall,
// sloped wood louvres in the corners, sliding glass doors in the middle of the back wall, the terrace's low rail
// beyond), _73 and _20 the back from across the pond (the terrace a low stone deck out over the water as wide as the
// glass bay and its grey frames, a low rail round it; walls straight up out of the water either side).
//
// The hall's frame is the model's (scripts/blender/suzhou_museum.py hall()): u east along 东北街 (the museum's turn,
// 0.258 rad), v north, from the middle of 中央大厅's roof box; the glass walls at v = ±(6.96 + 0.16), the footprint's
// front and back walls at v ≈ ±7.0. The door widths and heights here are the model's (suzhou_museum.py HALL_DOORS):
// change both together.
//
// Only with the Blender model (the old drawn museum, ?museum=old, has no doors): main.ts makes it and hands it to the
// terrain (the terrace), the walls (the doorways), the camera, the rescue and the crowd. The checks' node world has no
// model and so no lobby, as before.

import * as THREE from 'three';
import type { WorldData } from './types';
import { BuildingStyle } from './types';
import { SURFACE_Y } from './surfaceLevels';
import type { Platform } from './stationLayout';

/** The museum's turn (suzhou_museum.py TURN): every museum roof box is at it or a quarter turn off. */
const TURN = 0.258;
/** The museum's building count and its lobby's name, as the model was made from (buildings.ts checkMuseum). */
const MUSEUM_BUILDINGS = 38;
const HALL_NAME = '中央大厅';

/** Doorways in the front glass wall (u ranges): the glass doors either side of the round door (_31). */
export const FRONT_DOORS: readonly (readonly [number, number])[] = [[-2.82, -1.41], [1.41, 2.82]];
/** The sliding doors in the middle of the back glass wall, slid open (_15). */
export const BACK_DOOR: readonly [number, number] = [-0.887, 0.887];
/** Height of the doorways (the glass walls' lower transom, suzhou_museum.py: zt 2.6). */
export const DOOR_TOP = 2.6;
/**
 * The lobby floor's drawn height: a little over the forecourt's paving, which runs in under the front wall (its frame
 * is the gate's, 0.015 rad off the hall's), so the two never z-fight; 2 cm, a threshold.
 */
export const HALL_FLOOR = SURFACE_Y.museumForecourt + 0.02;
/** The terrace (u ±TERRACE_U, v from the back wall out to TERRACE_V): as wide as the glass bay and its frames (_73). */
export const TERRACE_U = 3.35;
export const TERRACE_V = 9.4;
/** Where the terrace starts (under the back wall: its walking area runs in under the chamfered corners). */
export const TERRACE_BACK = 6.5;
/** The terrace's low rail (_73, _15): its top over the deck, and how far in from the edge it stands. */
export const RAIL_TOP = 0.62;
export const RAIL_IN = 0.15;
/** The lowest of the lobby's ceilings (the sloped louvres where they meet the walls: suzhou_museum.py hall_inside), less a margin, for the camera. */
const CAMERA_CEILING = 5.7;

export interface MuseumHall {
  /** Index of 中央大厅 in world.buildings. */
  readonly index: number;
  /** Map point of the frame's (u, v). */
  at(u: number, v: number): [number, number];
  /** The frame's (u, v) of a map point. */
  local(x: number, y: number): [number, number];
  /** Inside the lobby's footprint (its floor). */
  inside(x: number, y: number): boolean;
  /** The lobby's ring (map) with its walking height, for Terrain.setPads. */
  floorPad: { ring: number[]; y: number };
  /** The terrace as a landing platform (Terrain stands people on it over the water; the banks under it are open). */
  terrace: Platform;
  /** How high the camera may go over a map point inside the lobby; null outside. */
  ceilingAt(x: number, y: number): number | null;
  /**
   * The lobby's walls for WallCollider in place of its footprint ring: the ring with the doorways cut out, and the
   * terrace's rail ([x0, y0, x1, y1, top] each); the doorways ([x0, y0, x1, y1]) stop vehicles only.
   */
  walls: number[][];
  doors: number[][];
  /** The front glass doors' doorways ([x0, y0, x1, y1]), shut by night (out of opening hours; ISSUES B203, 用户 12-02). */
  frontDoors: number[][];
  /** In the lobby or out on the terrace behind it: shutting the front doors would shut the player in. */
  within(x: number, y: number): boolean;
  /** The way a visitor walks in from the forecourt (the west glass door) and on into the west galleries, map points. */
  walkIn: [number, number][];
}

function inRing(ring: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 中央大厅's lobby, when the map's museum is the one the model was made from; null otherwise. */
export function museumHallOf(world: WorldData): MuseumHall | null {
  const all = world.buildings.map((b, i) => [b, i] as const).filter(([b]) => b.s === BuildingStyle.Museum);
  const halls = all.filter(([b]) => b.n != null && world.names[b.n] === HALL_NAME && b.g);
  if (all.length !== MUSEUM_BUILDINGS || halls.length !== 1) return null;
  const [b, index] = halls[0];
  const cx = b.g![0], cy = b.g![1], c = Math.cos(TURN), s = Math.sin(TURN);
  const at = (u: number, v: number): [number, number] => [cx + u * c - v * s, cy + u * s + v * c];
  const local = (x: number, y: number): [number, number] => {
    const dx = x - cx, dy = y - cy;
    return [dx * c + dy * s, -dx * s + dy * c];
  };
  const ring = b.p;
  const inside = (x: number, y: number) => inRing(ring, x, y);

  // The footprint ring, its front and back walls (the glass) cut at the doorways.
  const walls: number[][] = [], doors: number[][] = [], frontDoors: number[][] = [];
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = ring[i * 2], ay = ring[i * 2 + 1], bx = ring[j * 2], by = ring[j * 2 + 1];
    const [ua, va] = local(ax, ay), [ub, vb] = local(bx, by);
    const glass = Math.abs(va) > 6.9 && Math.abs(vb) > 6.9 && Math.abs(ua) < 3.0 && Math.abs(ub) < 3.0 && Math.abs(ub - ua) > 0.01;
    if (!glass) { walls.push([ax, ay, bx, by, b.h]); continue; }
    const gaps = (va < 0 ? FRONT_DOORS : [BACK_DOOR])
      .map(([g0, g1]) => [(g0 - ua) / (ub - ua), (g1 - ua) / (ub - ua)].sort((p, q) => p - q))
      .filter(([t0, t1]) => t1 > 0 && t0 < 1).sort((p, q) => p[0] - q[0]);
    const pt = (t: number) => [ax + (bx - ax) * t, ay + (by - ay) * t];
    let t = 0;
    for (const [t0, t1] of gaps) {
      if (t0 > t) walls.push([...pt(t), ...pt(Math.max(t, t0)), b.h]);
      doors.push([...pt(Math.max(0, t0)), ...pt(Math.min(1, t1))]);
      if (va < 0) frontDoors.push(doors[doors.length - 1]);
      t = Math.min(1, t1);
    }
    if (t < 1) walls.push([...pt(t), ...pt(1), b.h]);
  }
  // The terrace's rail: out from the chamfered corners, along the front, back to the other corner.
  const railTop = HALL_FLOOR + RAIL_TOP, ru = TERRACE_U - RAIL_IN, rv = TERRACE_V - RAIL_IN;
  const rail: [number, number][] = [[-ru, 6.6], [-ru, rv], [ru, rv], [ru, 6.6]];
  for (let k = 0; k + 1 < rail.length; k++) walls.push([...at(...rail[k]), ...at(...rail[k + 1]), railTop]);

  const [tx, ty] = at(0, (TERRACE_BACK + TERRACE_V) / 2);
  const terrace: Platform = { cx: tx, cy: ty, ux: c, uy: s, hl: TERRACE_U, hw: (TERRACE_V - TERRACE_BACK) / 2, h0: HALL_FLOOR, h1: HALL_FLOOR };
  return {
    index, at, local, inside,
    floorPad: { ring, y: HALL_FLOOR },
    terrace,
    ceilingAt: (x, y) => (inside(x, y) ? CAMERA_CEILING : null),
    walls, doors, frontDoors,
    within: (x, y) => {
      if (inside(x, y)) return true;
      const [u, v] = local(x, y);
      // The terrace, and the front doorways' threshold out to a stride past the glass (not shut on someone in them).
      return (Math.abs(u) < TERRACE_U + 0.3 && v > 6.0 && v < TERRACE_V + 0.3) || (Math.abs(u) < 3.2 && v > -8.0 && v < -6.0);
    },
    // In by the west glass door, across the lobby and into the west galleries by the wall they share (西廊).
    walkIn: [at(-2.1, -9.5), at(-2.1, -6.2), at(-3.6, -2.5), at(-5.0, 1.2)],
  };
}

/** 苏州博物馆 opens 9:00–17:00 (scenicGates.ts queueWanted); out of those hours its front glass doors are shut. */
export function museumOpenAt(minutes: number): boolean {
  const h = (((minutes % 1440) + 1440) % 1440) / 60;
  return h >= 9 && h < 17;
}

/** The glass wall's line in front (suzhou_museum.py hall: vf = -(V0 + GF), 6.96 + 0.16). */
const FRONT_V = -7.12;

/**
 * The front glass doors shut (ISSUES B203, 用户 12-02): two leaves in each doorway, dark glass in thin steel frames as the
 * glass wall either side (by night the museum's glass stays dark, buildings.ts MUSEUM_GLASS). Shown only while shut.
 */
export function museumShutDoors(hall: MuseumHall): THREE.Group {
  const group = new THREE.Group();
  group.name = 'museum shut doors';
  // (A little of their own light for the night sky they mirror, as the glass either side does: else they read as holes.)
  const glass = new THREE.MeshStandardMaterial({ color: '#56616a', roughness: 0.15, metalness: 0, emissive: '#2a3238' });
  const steel = new THREE.MeshStandardMaterial({ color: '#5c5f62', roughness: 0.6, metalness: 0, emissive: '#15171a' });
  const y0 = HALL_FLOOR, y1 = DOOR_TOP;
  const box = (u0: number, u1: number, v: number, t: number, z0: number, z1: number, mat: THREE.Material) => {
    const [x, y] = hall.at((u0 + u1) / 2, v);
    const m = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(u1 - u0), z1 - z0, t), mat);
    m.position.set(x, (z0 + z1) / 2, -y);
    m.rotation.y = TURN;
    group.add(m);
  };
  for (const [d0, d1] of FRONT_DOORS) {
    const mid = (d0 + d1) / 2;
    for (const [a, b] of [[d0 + 0.02, mid - 0.005], [mid + 0.005, d1 - 0.02]]) {
      box(a, b, FRONT_V, 0.03, y0 + 0.08, y1 - 0.06, glass);
      // The leaf's frame: stiles, a top rail and a deeper kick rail at the foot; a pull handle by the meeting stiles.
      box(a, a + 0.05, FRONT_V, 0.06, y0, y1, steel);
      box(b - 0.05, b, FRONT_V, 0.06, y0, y1, steel);
      box(a, b, FRONT_V, 0.06, y1 - 0.07, y1, steel);
      box(a, b, FRONT_V, 0.06, y0, y0 + 0.14, steel);
      const hu = a < mid ? b - 0.12 : a + 0.12;
      for (const sv of [-1, 1]) box(hu - 0.015, hu + 0.015, FRONT_V + sv * 0.06, 0.03, 0.85, 1.35, steel);
    }
  }
  group.visible = false;
  return group;
}
