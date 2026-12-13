// The hall, exit corridors, platform stairs and gallery of a city station,
// drawn from its plan in the station frame S (ISSUES B255). Metro.mount
// places the group in the occupied face's frame.
import * as T from 'three';
import { cabin } from './lift';
import { gallery } from './gallery';
import { Parts } from './model';
import { connections, guideTiles } from './path';
import { MID, RAMP } from './island';
import { serving } from './network';
import { amber, black, board, flap, green, metal, pane, slab, stairs, strip as lamp, wall } from './hall';
import {
  COLUMN,
  CORE_TOP,
  HALL_Y,
  HEAD_OUT,
  arrival,
  cores,
  deep,
  heading,
  inside,
  project,
  stairCores,
  toS,
  type Deck,
  type Plan,
  type Pose,
} from './stationPlan';
import { EDGE, ISLAND, SIDE_WALL, TRANSFER_W, transferDoor } from './island';
import { exhibition } from './lightboxes';
import { dressHall } from './architecture';
import { theme } from './signage';

const P = Math.PI;
/** Yaw of a box whose local +x runs along (ux, uz). */
const yawOf = (ux: number, uz: number) => Math.atan2(-uz, ux);
const CEILING = 3.94,
  CORRIDOR = 3.3;
let displays: ReturnType<typeof exhibition> | undefined;

/** Hall-level floors a walker can stand on, for deciding where walls go. */
function openAt(plan: Plan, x: number, z: number) {
  for (const s of plan.strips) {
    if (s.kind === 'landing') continue;
    if (!inside(s, x, z)) continue;
    if (s.kind !== 'flight') return true;
    const { t, L } = project(s, x, z);
    if (s.ya + ((s.yb - s.ya) * t) / L < HALL_Y + 0.6) return true;
  }
  return plan.discs.some((d) => Math.hypot(x - d.x, z - d.z) < d.r);
}

/** 乐桥 (B256): from the head of one of line 1's escalators along a short
 * passage to the door in a side platform's back wall. Each side shows the
 * other as a stand-in while the walker belongs to it: the platform past the
 * door from the passage, the island at the escalator's foot from above. */
/** What a stair from the hall leads to: the line, and on a side platform
 * its direction, and at 乐桥 the transfer to line 1 beyond it (B256). */
function platformName(plan: Plan, d: Deck, nth: number) {
  const line = serving(plan.station).find((l) => l.id === d.line)!;
  if (!d.side) return line.id + ' 号线   站台  Platform';
  const t = plan.transfer?.side === d ? serving(plan.station).find((l) => l.id === plan.transfer!.deck.line) : undefined;
  return line.id + ' 号线  往' + line.ends[nth] + (t ? '  ·  经此换乘 ' + t.id + ' 号线' : '');
}
function transferPassage(g: T.Group, p: Parts, plan: Plan, pose: Pose, core: number, floor: T.Material) {
  const t = plan.transfer!,
    faceB = t.faces[core],
    y = pose.y + 6,
    high = 3,
    at = (u: number, v: number) => toS(pose, u, v);
  const end = CORE_TOP + HEAD_OUT;
  const mid = at((CORE_TOP + end) / 2 - 0.5, MID);
  p.turned(floor, mid.x, y - 0.05, mid.z, HEAD_OUT + 1, 0.1, TRANSFER_W, pose.a);
  p.turned(wall, mid.x, y + high + 0.06, mid.z, HEAD_OUT + 1, 0.12, TRANSFER_W + 0.3, pose.a);
  for (const k of [-1, 1]) {
    const w = at((CORE_TOP + end) / 2 - 0.5, MID + k * (TRANSFER_W / 2 + 0.07));
    p.turned(wall, w.x, y + high / 2, w.z, HEAD_OUT + 1, high, 0.14, pose.a);
    p.turned(black, w.x, y + 0.11, w.z, HEAD_OUT + 1, 0.22, 0.16, pose.a);
  }
  for (let i = 0; i < 3; i++) {
    const c = at(CORE_TOP + 0.4 + i * 0.9, MID);
    p.turned(lamp, c.x, y + high - 0.01, c.z, 0.5, 0.02, 1.6, pose.a);
  }
  // Stand-in of the platform beyond the door, seen from line 1's frame.
  const side = cores(t.side)[faceB ? 1 : 0],
    sat = (u: number, v: number) => toS(side, u, v),
    dx = transferDoor(faceB);
  const platform = new T.Group(),
    q = new Parts();
  platform.name = 'standin-platform';
  const c = sat(dx, (EDGE + SIDE_WALL) / 2);
  q.turned(floor, c.x, -0.05, c.z, 14, 0.1, SIDE_WALL - EDGE, side.a);
  q.turned(wall, c.x, 3.94, c.z, 14, 0.12, SIDE_WALL - EDGE + 2, side.a);
  for (const k of [-1, 1]) {
    const w = sat(dx + k * (TRANSFER_W / 2 + 3.5), SIDE_WALL + 0.08);
    q.turned(wall, w.x, 1.98, w.z, 7, 3.96, 0.16, side.a);
  }
  const lintel = sat(dx, SIDE_WALL + 0.08);
  q.turned(wall, lintel.x, 3.33, lintel.z, TRANSFER_W, 1.26, 0.16, side.a);
  const edge = sat(dx, EDGE - 0.02);
  q.turned(amber, edge.x, 0.003, edge.z, 14, 0.006, 0.1, side.a);
  const pit = sat(dx, EDGE - 2.5);
  q.turned(black, pit.x, 1.2, pit.z, 14, 5, 4.9, side.a);
  q.finish(platform);
  g.add(platform);
  // Over the door, on the platform side: where line 1 is.
  const lines = serving(plan.station),
    one = lines.find((l) => l.id === t.deck.line)!;
  const over = sat(dx, SIDE_WALL - 0.03);
  board(g, '↑  ' + one.id + ' 号线   换乘  Transfer', one.color, over.x, 3.3, over.z, side.a + P, TRANSFER_W);
  // Stand-in of the island at the escalator's foot, seen from the platform.
  const island = new T.Group(),
    r = new Parts();
  island.name = 'standin-island';
  const f = at(RAMP - 4, MID);
  r.turned(floor, f.x, pose.y - 0.05, f.z, 9, 0.1, ISLAND - 2 * EDGE, pose.a);
  r.turned(wall, f.x, pose.y + 3.94, f.z, 9, 0.12, ISLAND - 2 * EDGE, pose.a);
  for (const k of [-1, 1]) {
    const e = at(RAMP - 4, MID + k * (MID - EDGE - 0.02));
    r.turned(amber, e.x, pose.y + 0.003, e.z, 9, 0.006, 0.1, pose.a);
    const v = at(RAMP - 4, MID + k * (MID + 0.5));
    r.turned(black, v.x, pose.y + 1.5, v.z, 9, 5, 4.9, pose.a);
  }
  r.finish(island);
  g.add(island);
}

export function planHall(plan: Plan) {
  const g = new T.Group(),
    p = new Parts(),
    floor = slab(plan.station);
  const hallLevel = plan.strips.filter((s) => s.ya === HALL_Y && s.yb === HALL_Y && s.kind !== 'landing');
  const inHole = (x: number, z: number) =>
    plan.holes.some((o) => {
      const { t, q, L } = project(o, x, z);
      return t > -0.05 && t < L + 0.05 && Math.abs(q) < o.w / 2 + 0.05;
    });
  // Floors in 1 m slabs along each strip, skipping the openings.
  for (const s of hallLevel) {
    if (s.kind === 'gallery') continue;
    const { L } = project(s, s.bx, s.bz);
    const ux = (s.bx - s.ax) / L,
      uz = (s.bz - s.az) / L,
      yaw = yawOf(ux, uz);
    for (let t = 0.5; t < L; t += 1)
      for (let q = -s.w / 2 + 0.5; q < s.w / 2; q += 1) {
        const x = s.ax + ux * t + uz * q,
          z = s.az + uz * t - ux * q;
        if (inHole(x, z)) continue;
        p.turned(floor, x, HALL_Y - 0.05, z, 0.995, 0.098, Math.min(0.995, s.w / 2 - q + 0.5), yaw);
      }
    const mx = (s.ax + s.bx) / 2,
      mz = (s.az + s.bz) / 2;
    const high = s.kind === 'hall' ? CEILING : CORRIDOR;
    p.turned(black, mx, HALL_Y + high + 0.1, mz, L, 0.1, s.w, yaw);
    if (s.kind === 'hall') {
      // The hall's slatted ceiling across its width, with lamp channels
      // every 4 m, as in the square halls.
      for (let t = 0.1; t < L; t += 0.2) p.turned(wall, s.ax + ux * t, HALL_Y + 3.84, s.az + uz * t, 0.105, 0.21, s.w, yaw);
      for (let t = 2; t < L - 1; t += 4) {
        const x = s.ax + ux * t,
          z = s.az + uz * t;
        p.turned(metal, x, HALL_Y + 3.63, z, 0.56, 0.07, s.w, yaw);
        for (let q = -s.w / 2 + 1; q < s.w / 2 - 0.5; q += 2)
          p.turned(lamp, x + uz * q, HALL_Y + 3.585, z - ux * q, 0.44, 0.05, 1.936, yaw);
      }
      continue;
    }
    p.turned(wall, mx, HALL_Y + high - 0.06, mz, L, 0.12, s.w, yaw);
    // Light strips along the ceiling.
    for (let q = -s.w / 2 + 2; q < s.w / 2 - 1; q += 4)
      p.turned(lamp, mx + uz * q, HALL_Y + high - 0.15, mz - ux * q, L - 1, 0.04, 0.3, yaw);
  }
  // The station's own wall studies and ceiling details, drawn for the
  // 28 x 20 m square hall, stretched over the middle of the long hall.
  const main = plan.strips.find((s) => s.kind === 'hall');
  if (main) {
    const dress = new T.Group(),
      parts = new Parts();
    dressHall(plan.station, parts, false);
    parts.finish(dress);
    const { L } = project(main, main.bx, main.bz);
    const ux = (main.bx - main.ax) / L,
      uz = (main.bz - main.az) / L,
      sc = main.w / 20;
    dress.rotation.y = yawOf(ux, uz);
    dress.scale.z = sc;
    dress.position.set((main.ax + main.bx) / 2 + 32 * sc * uz, 0, (main.az + main.bz) / 2 - 32 * sc * ux);
    g.add(dress);
  }
  for (const d of plan.discs) {
    p.add(floor, d.x, HALL_Y - 0.05, d.z, d.r * 2, 0.098, d.r * 2, 0, new T.CylinderGeometry(0.5, 0.5, 1, 24));
    p.add(wall, d.x, HALL_Y + CORRIDOR - 0.06, d.z, d.r * 2, 0.12, d.r * 2, 0, new T.CylinderGeometry(0.5, 0.5, 1, 24));
  }
  // Walls wherever a hall-level floor ends and no other floor continues.
  for (const s of hallLevel) {
    if (s.kind === 'gallery') continue;
    const { L } = project(s, s.bx, s.bz);
    const ux = (s.bx - s.ax) / L,
      uz = (s.bz - s.az) / L;
    const high = s.kind === 'hall' ? CEILING : CORRIDOR;
    const edges: [number, number, number, number, number][] = [];
    for (const k of [-1, 1]) edges.push([0, (k * s.w) / 2, L, 0, k]);
    if (s.closed || s.kind === 'lift') for (const k of [0, 1]) edges.push([k * L, -s.w / 2, 0, s.w, k ? 2 : -2]);
    for (const [t0, q0, dt, dq, k] of edges) {
      const len = Math.hypot(dt, dq),
        n = Math.ceil(len / 0.5);
      for (let i = 0; i < n; i++) {
        const t = t0 + (dt * (i + 0.5)) / n,
          q = q0 + (dq * (i + 0.5)) / n;
        const x = s.ax + ux * t + uz * q,
          z = s.az + uz * t - ux * q;
        // Outward normal of this edge.
        const [nt, nq] = Math.abs(k) === 2 ? [Math.sign(k), 0] : [0, k];
        const nx = ux * nt + uz * nq,
          nz = uz * nt - ux * nq;
        if (openAt(plan, x + nx * 0.3, z + nz * 0.3)) continue;
        const yaw = yawOf(-nz, nx);
        p.turned(wall, x + nx * 0.07, HALL_Y + high / 2, z + nz * 0.07, len / n + 0.02, high, 0.14, yaw);
        p.turned(black, x - nx * 0.02, HALL_Y + 0.11, z - nz * 0.02, len / n + 0.02, 0.22, 0.03, yaw);
      }
    }
  }
  // Each platform's stair core, its cheeks, and a railing round the opening.
  for (const d of plan.decks)
    stairCores(d).forEach((pose, nth) => {
      const turn = P / 2 + pose.a;
      const at = (u: number, v: number) => toS(pose, u, v);
      // A B3 core never reaches the hall: it keeps its roof and walls. Only a
      // flight that rises through the hall floor is open above.
      const core = stairs(false, false, 1, !deep(d));
      const foot = at(RAMP, MID);
      core.position.set(foot.x, pose.y, foot.z);
      core.rotation.y = turn;
      g.add(core);
      for (let j = 0; j < 36; j++) {
        const top = Math.min(3.9, (j + 1) / 6);
        for (const k of [-1, 1]) {
          const c = at(RAMP + (j + 0.5) / 3, MID + k * 1.45);
          p.turned(wall, c.x, pose.y + top / 2, c.z, 1 / 3, top, 0.1, pose.a);
        }
      }
      // Lining of the shaft from the platform ceiling to the hall slab, so the
      // flight is not open to the void beside it (B255): along both sides of
      // the opening, and a bulkhead over the foot of the flight.
      const shaft = (from: number, to: number, low: number, header: number) => {
        const top = HALL_Y - 0.1 - pose.y;
        for (const k of [-1, 1]) {
          const w = at((from + to) / 2, MID + k * 1.56);
          p.turned(wall, w.x, pose.y + (low + top) / 2, w.z, to - from, top - low, 0.1, pose.a);
        }
        const b = at(from, MID);
        p.turned(wall, b.x, pose.y + (header + top) / 2, b.z, 0.1, top - header, 3.22, pose.a);
      };
      // Under the head of the flight, the box closing the core end on the island.
      for (const k of [-1, 1]) {
        const w = at(2, MID + k * 1.45);
        p.turned(wall, w.x, pose.y + 1.95, w.z, 3, 3.9, 0.1, pose.a);
      }
      const end = at(3.5, MID);
      p.turned(wall, end.x, pose.y + 1.95, end.z, 0.1, 3.9, 3, pose.a);
      p.turned(
        black,
        end.x + Math.cos(pose.a) * 0.06,
        pose.y + 0.11,
        end.z - Math.sin(pose.a) * 0.06,
        0.03,
        0.22,
        3,
        pose.a,
      );
      const lid = at((CORE_TOP + 3.5) / 2, MID);
      p.turned(wall, lid.x, pose.y + 3.94, lid.z, 3.5 - CORE_TOP, 0.12, 3, pose.a);
      if (d.twin) transferPassage(g, p, plan, pose, nth, floor);
      else if (deep(d)) {
        const second = stairs(false, false, 1, true);
        const head = at(CORE_TOP, MID);
        second.position.set(head.x, pose.y + 6, head.z);
        second.rotation.y = turn;
        g.add(second);
        // Over the end of the first flight's roof (9.25 m at its head).
        shaft(RAMP + 12, CORE_TOP + 12, 3.82, 9.25);
      } else shaft(RAMP - 0.35, CORE_TOP, 3.82, 3.82);
      const lines = serving(plan.station);
      const line = lines.find((l) => l.id === d.line) ?? lines[0];
      if (!d.twin) {
        const sign = at(deep(d) ? CORE_TOP + 12.4 : CORE_TOP + 0.5, MID);
        board(g, '↓  ' + platformName(plan, d, nth), line.color, sign.x, HALL_Y + 2.8, sign.z, turn + P);
        p.turned(black, sign.x, HALL_Y + 3.4, sign.z, 0.12, 1.1, 0.12, pose.a);
      }
      // At 乐桥 line 1's escalators lead to line 4's platforms, and only
      // through them to the hall (B256): the sign names the platform.
      const to = plan.transfer && lines.find((l) => l.id === plan.transfer!.side.line);
      const text =
        d.twin && to
          ? '↑  ' + to.id + ' 号线  往' + to.ends[plan.transfer!.faces[nth] ? 1 : 0] + '   出口  Exit'
          : '↑  站厅   出口  Exit';
      board(
        g,
        text,
        d.twin && to ? to.color : '#f5b335',
        at(RAMP - 0.3, MID).x,
        pose.y + 3.3,
        at(RAMP - 0.3, MID).z,
        turn - P,
      );
      // Tactile guide tiles of the island, turned with the deck.
      for (const t of guideTiles) {
        const c = at(t.x, t.z);
        p.turned(amber, c.x, pose.y + t.y + 0.005, c.z, t.dx, 0.01, t.dz, pose.a);
      }
    });
  for (const o of plan.holes) {
    const { L } = project(o, o.bx, o.bz);
    const ux = (o.bx - o.ax) / L,
      uz = (o.bz - o.az) / L,
      yaw = yawOf(ux, uz);
    for (const k of [-1, 1]) {
      const x = (o.ax + o.bx) / 2 + uz * k * (o.w / 2 + 0.1),
        z = (o.az + o.bz) / 2 - ux * k * (o.w / 2 + 0.1);
      p.turned(metal, x, HALL_Y + 1.05, z, L + 0.2, 0.05, 0.05, yaw);
      p.turned(wall, x, HALL_Y + 0.5, z, L + 0.2, 1, 0.08, yaw);
    }
    const x = o.ax - ux * 0.1,
      z = o.az - uz * 0.1;
    p.turned(metal, x, HALL_Y + 1.05, z, 0.05, 0.05, o.w + 0.3, yaw);
    p.turned(wall, x, HALL_Y + 0.5, z, 0.08, 1, o.w + 0.3, yaw);
  }
  // Inside each gate line, where more than one stair leaves the paid area: a
  // board per stair, its arrow pointing at that stair's head (B256: at 乐桥
  // the two side platforms, each the way to line 1 too).
  const heads = plan.decks
    .filter((d) => !d.twin)
    .flatMap((d) => cores(d).map((pose, nth) => ({ d, nth, head: toS(pose, arrival(d) + 1.5, MID) })));
  if (heads.length > 1)
    for (const gt of plan.gates) {
      const fx = -gt.nx,
        fz = -gt.nz;
      // Boards in the order their stairs lie, left to right as walked in.
      const side = (h: (typeof heads)[number]) => (h.head.x - gt.x) * -fz + (h.head.z - gt.z) * fx;
      [...heads]
        .sort((a, b) => side(a) - side(b))
        .forEach((h, i) => {
          const across = (i - (heads.length - 1) / 2) * 3.1;
          const bx = gt.x + fx * 3 - fz * across,
            bz = gt.z + fz * 3 + fx * across;
          const vx = h.head.x - bx,
            vz = h.head.z - bz;
          const rel = Math.atan2(vx * -fz + vz * fx, vx * fx + vz * fz),
            a = Math.abs(rel);
          const arrow =
            a < P / 8
              ? '↑'
              : a < (3 * P) / 8
                ? rel > 0
                  ? '↗'
                  : '↖'
                : a < (3 * P) / 4
                  ? rel > 0
                    ? '→'
                    : '←'
                  : rel > 0
                    ? '↘'
                    : '↙';
          const line = serving(plan.station).find((l) => l.id === h.d.line)!;
          board(
            g,
            arrow + '  ' + platformName(plan, h.d, h.nth),
            line.color,
            bx,
            HALL_Y + 2.75,
            bz,
            heading(gt.nx, gt.nz),
            3,
          );
          p.turned(black, bx, HALL_Y + 3.35, bz, 0.06, 0.7, 0.06, 0);
        });
    }
  // The paid boundary: railings, and a line of gates in the middle of each.
  for (const f of plan.fences) {
    const L = Math.hypot(f.bx - f.ax, f.bz - f.az),
      ux = (f.bx - f.ax) / L,
      uz = (f.bz - f.az) / L,
      yaw = yawOf(ux, uz);
    const lo = f.posts.length ? f.posts[0] - 0.2 : L,
      hi = f.posts.length ? f.posts.at(-1)! + 0.2 : L;
    for (const [a, b] of [
      [0, lo],
      [hi, L],
    ]) {
      if (b - a < 0.05) continue;
      const m = (a + b) / 2;
      // Stainless top rail and posts holding tempered glass, as in Suzhou's halls (B256).
      p.turned(metal, f.ax + ux * m, HALL_Y + 1.1, f.az + uz * m, b - a, 0.05, 0.05, yaw);
      p.turned(pane, f.ax + ux * m, HALL_Y + 0.6, f.az + uz * m, b - a, 0.92, 0.02, yaw);
      p.turned(metal, f.ax + ux * m, HALL_Y + 0.07, f.az + uz * m, b - a, 0.04, 0.04, yaw);
      for (let t = a; t <= b + 0.01; t += Math.max(0.5, (b - a) / Math.ceil((b - a) / 1.5)))
        p.turned(metal, f.ax + ux * t, HALL_Y + 0.55, f.az + uz * t, 0.05, 1.1, 0.05, yaw);
    }
    for (const t of f.posts) {
      const x = f.ax + ux * t,
        z = f.az + uz * t;
      p.turned(metal, x, HALL_Y + 0.475, z, 0.34, 0.94, 1.56, yaw);
      p.turned(black, x, HALL_Y + 0.97, z, 0.35, 0.066, 1.58, yaw);
      // Flap leaves shut across both neighbouring lanes, none on the row's outer faces (B256).
      for (const k of [-1, 1])
        if (f.posts.some((q) => Math.abs(q - t - k * 2) < 0.01))
          flap(g, x + ux * k * 0.17, HALL_Y + 0.85, z + uz * k * 0.17, yaw + (k > 0 ? 0 : P), 0.81);
      for (const k of [-1, 1]) {
        p.turned(green, x - uz * k * 0.785, HALL_Y + 0.75, z + ux * k * 0.785, 0.135, 0.055, 0.016, yaw);
        p.turned(black, x - uz * k * 0.53, HALL_Y + 1.05, z + ux * k * 0.53, 0.26, 0.11, 0.32, yaw);
      }
    }
  }
  // Ticket machines against the long wall, on the unpaid side of a gate line.
  const gate = plan.gates[0],
    hall0 = plan.hall[0];
  if (gate)
    for (let j = 0; j < 3; j++) {
      const x = gate.x + gate.nx * (4 + j * 1.28),
        z = MID + hall0.w / 2 - 0.5;
      if (!inside(hall0, x, z)) continue;
      p.add(metal, x, HALL_Y + 1.05, z, 1.25, 2.1, 0.9);
      p.add(black, x, HALL_Y + 1.42, z - 0.46, 1.1, 1.13, 0.06);
      p.add(green, x - 0.25, HALL_Y + 1.084, z - 0.5, 0.268, 0.016, 0.016);
    }
  // Street corridors: a sign at each mouth, then the flight or the lift.
  for (const d of plan.doors) {
    const [A, B0] = d.path;
    const out = heading(B0.x - A.x, B0.z - A.z);
    const up = heading(d.dx, d.dz);
    const isGallery = connections.some((c) => c.name === d.owner);
    const label = isGallery ? '↑ ' + d.number + ' 号口' : '↑  ' + d.number + '  出口  Exit';
    board(g, label, '#f4be42', A.x + Math.sin(out) * 0.4, HALL_Y + 2.7, A.z + Math.cos(out) * 0.4, out + P);
    if (d.lift) {
      const car = cabin();
      car.position.set(d.x - d.dx * 2, car.position.y, d.z - d.dz * 2);
      car.rotation.y = up;
      g.add(car);
      continue;
    }
    const flight = stairs(true, d.open, d.belts);
    flight.scale.x = d.scale;
    flight.position.set(d.foot.x, HALL_Y, d.foot.z);
    flight.rotation.y = up;
    g.add(flight);
    const sign = { x: d.foot.x + d.dx * 12, z: d.foot.z + d.dz * 12 };
    board(g, plan.station + '   ↓  站厅', '#54ad9a', sign.x, HALL_Y + 8.44, sign.z, up);
  }
  // The gallery, with its openings where the routed corridors leave it.
  if (plan.gallery) {
    const c = connections.find((c) => c.name === plan.gallery!.name)!;
    const branches = c.branches.map((b) => {
      const door = plan.doors.find((d) => d.owner === c.name && d.number === b.number);
      if (!door) return b;
      const l = { x: door.path[0].x - plan.gallery!.pose.x, z: door.path[0].z - plan.gallery!.pose.z };
      const ca = Math.cos(plan.gallery!.pose.a),
        sa = Math.sin(plan.gallery!.pose.a);
      const local = { x: l.x * ca - l.z * sa, z: l.x * sa + l.z * ca };
      return { ...b, along: local.x, side: Math.sign(local.z) || 1, scale: door.scale };
    });
    const walk = gallery({ ...c, branches });
    walk.position.set(plan.gallery.pose.x, HALL_Y, plan.gallery.pose.z);
    walk.rotation.y = plan.gallery.pose.a;
    g.add(walk);
  }
  // Lights along the hall and an exhibit on its unpaid long wall.
  displays ??= exhibition();
  const { L } = project(hall0, hall0.bx, hall0.bz);
  for (let t = 8; t < L - 4; t += 16) {
    const light = new T.PointLight(0xfff7ed, 42, 15);
    light.position.set(hall0.ax + t, HALL_Y + 3.36, MID);
    g.add(light);
  }
  // Backlit city exhibits along both long walls, wherever the wall runs
  // unbroken for the panel; the middle 30 m keeps the station's own study.
  {
    const ux = (hall0.bx - hall0.ax) / L,
      uz = (hall0.bz - hall0.az) / L;
    let n = 0;
    for (const k of [-1, 1])
      for (let t = 6; t < L - 6; t += 14) {
        if (Math.abs(t - L / 2) < 15) continue;
        const at = (dt: number, inset: number) => {
          const q = k * (hall0.w / 2 - inset);
          return { x: hall0.ax + ux * (t + dt) + uz * q, z: hall0.az + uz * (t + dt) - ux * q };
        };
        const solid = [-3.6, -1.8, 0, 1.8, 3.6].every((dt) => {
          const o = at(dt, -0.3);
          return !openAt(plan, o.x, o.z);
        });
        if (!solid) continue;
        const c = at(0, 0.2),
          yaw = yawOf(ux, uz) + (k > 0 ? 0 : P);
        const panel = new T.Mesh(new T.PlaneGeometry(6.92, 1.73), displays[(n++ + plan.station.length) % 3]);
        panel.position.set(c.x, HALL_Y + 1.75, c.z);
        panel.rotation.y = yaw;
        g.add(panel);
        const b = at(0, 0.13);
        p.turned(black, b.x, HALL_Y + 1.75, b.z, 7.04, 1.86, 0.095, yawOf(ux, uz));
        for (const h of [0.81, 2.69]) {
          const r = at(0, 0.18);
          p.turned(metal, r.x, HALL_Y + h, r.z, 7.08, 0.038, 0.04, yawOf(ux, uz));
        }
      }
  }
  // The hall's columns: clad square, with the station's trim at the corners.
  const trim = new T.MeshStandardMaterial({ color: theme(plan.station)[0], metalness: 0.31, roughness: 0.27 });
  {
    const yaw = yawOf((hall0.bx - hall0.ax) / L, (hall0.bz - hall0.az) / L);
    const c0 = Math.cos(yaw),
      s0 = Math.sin(yaw);
    for (const c of plan.columns) {
      const side = COLUMN * 2;
      p.turned(wall, c.x, HALL_Y + CEILING / 2, c.z, side, CEILING, side, yaw);
      p.turned(black, c.x, HALL_Y + 0.11, c.z, side + 0.04, 0.22, side + 0.04, yaw);
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          // Local (a, b) corner turned like the box: local x -> (cos, -sin).
          const lx = a * (COLUMN - 0.01),
            lz = b * (COLUMN - 0.01);
          p.turned(trim, c.x + lx * c0 + lz * s0, HALL_Y + 1.95, c.z - lx * s0 + lz * c0, 0.06, 2.93, 0.06, yaw);
        }
    }
  }
  p.finish(g);
  g.userData.plan = plan.station;
  return g;
}
