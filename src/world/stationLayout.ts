import type { StationData, WorldData } from './types';
import plan from './railway.json';
import { STATION_Y } from './surfaceLevels';

// 苏州站南广场 laid out (ISSUES B74): where each part of the square stands in its frame (u along the station front,
// east-north-east; v toward the station; the origin at 范仲淹's statue; metres at the real size), the heights people
// stand at, the ground the player may walk at the station, and the floating landings. No drawing here: terrain.ts,
// collision and the crowd read this, station.ts and ferry.ts draw from it.
//
// The real square (OSM, Esri and Google satellite, news photos 2013-2026, ISSUES B74): the station's front is 200 m
// long; the square in front of it runs 38 m past the statue to the water, 144 m wide between the two covered
// walkways (连廊), which step out to 208 m nearer the station. The walkways come down from the station's ends to a
// pavilion at each front corner, by a floating landing; along the water a walk a metre below the square, steps down
// to it all along the front, and on the axis a viewing platform out into the moat.

export interface StationFrame {
  ox: number; oy: number; ux: number; uy: number;
  /** Map point of (u, v). */
  at(u: number, v: number): [number, number];
  /** (u, v) of a map point. */
  uv(x: number, y: number): [number, number];
}

export function stationFrame(s: StationData): StationFrame {
  const [ox, oy] = s.o, ux = Math.cos(s.a), uy = Math.sin(s.a);
  return {
    ox, oy, ux, uy,
    at: (u, v) => [ox + ux * u - uy * v, oy + uy * u + ux * v],
    uv: (x, y) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux],
  };
}

/** A box in the frame: u0..u1 × v0..v1. */
export type Box = [number, number, number, number];

/** The parts of the square (u, v metres; heights above the square's paving unless said). */
export const SQUARE = {
  /** The main hall: its glass front at v = front, the roof's eave out to v = eave, 24.5 m to the top of the roof. */
  hall: { half: 112, front: plan.front, back: plan.back, eave: 46, glass: 15, soffit: 19.5, fascia: 24, top: 25 },
  /** The platforms' roofs either side behind it (white, diamond lattice) and the low white blocks at its ends. */
  canopy: { u0: 112, u1: 262, v0: 118, v1: 236, h: 14 },
  annex: { u0: 112, u1: 142, v0: 62, v1: 118, h: 9 },
  /** The middle of the square between the walkways' near legs, and the wider part nearer the station. */
  middle: [-72, 72, -26, 18] as Box,
  north: [-104, 104, 18, 62] as Box,
  /** The steps down to the waterfront walk along the front: from v0 (the walk) up to v1 (the square). */
  steps: { u: 72, v0: -30, v1: -26, n: 8 },
  /** The waterfront walk (at ground level) from end to end, the quay along its water side. */
  walk: { u0: -125, u1: 140, v0: -38, v1: -30 },
  /**
   * The covered walkway on the west (the east one mirrors it): pieces [u0, u1, v0, v1], which side is open to the
   * square ('u+' toward +u, 'v+' toward +v), its back wall [u0, v0, u1, v1]; 6 m wide, 4.4 m to the eaves (the
   * statues' photos).
   */
  corridor: [
    { box: [-110, -104, 12, 62] as Box, open: 'u+' as const, back: [-110, 12, -110, 62] },
    { box: [-110, -78, 12, 18] as Box, open: 'v+' as const, back: [-110, 12, -78, 12] },
    { box: [-78, -72, -2, 18] as Box, open: 'u+' as const, back: [-78, -2, -78, 12] },
  ],
  corridorEave: 4.4,
  corridorRidge: 5.6,
  /** The pavilion at the west front corner (the east one mirrors it): built round a courtyard (回), hipped roofs. */
  pavilion: { box: [-104, -72, -30, -2] as Box, eave: 5.2, ridge: 8.4, court: 9 },
  /** Lamp posts down both sides of the axis. */
  lamps: { u: 11, v: [-22, -10, 14, 26, 38, 50] },
  /** Planted squares nearer the station, two by two each side ([u0, u1] and [v0, v1] pairs; mirrored). */
  groves: { u: [[-94, -80], [-64, -50]], v: [[24, 36], [44, 56]] },
  /** The tree beds at the front corners of the square, either side of the steps. */
  beds: [[-66, -30, -24, -14], [30, 66, -24, -14]] as Box[],
};

/**
 * 范仲淹 on the axis facing the station (坐南朝北), and the seven others along the walkways facing the axis: on the
 * west 泰伯, 言偃, 白居易, 顾炎武 (坐西朝东), on the east 伍子胥, 孙武, 祖冲之 (坐东朝西). By 吴为山, 2013.
 * `facing`: the way they look, an angle in the frame (0 along +u).
 */
export const STATUES: { who: string; u: number; v: number; facing: number }[] = [
  { who: '范仲淹', u: 0, v: 0, facing: Math.PI / 2 },
  { who: '泰伯', u: -62, v: 12, facing: 0 },
  { who: '言偃', u: -62, v: 2, facing: 0 },
  { who: '白居易', u: -62, v: -8, facing: 0 },
  { who: '顾炎武', u: -62, v: -18, facing: 0 },
  { who: '伍子胥', u: 62, v: 10, facing: Math.PI },
  { who: '孙武', u: 62, v: -2, facing: Math.PI },
  { who: '祖冲之', u: 62, v: -14, facing: Math.PI },
];

/** Plinths: 范仲淹's of black granite, 4.4 m square and 2.6 m high; the others' low, 2.4 m square. */
export const PLINTH = { main: { half: 2.2, h: 2.6 }, side: { half: 1.2, h: 0.3 } };

const mirror = (b: Box): Box => [-b[1], -b[0], b[2], b[3]];

/** All the walkway pieces, both sides. */
export function corridorPieces(): { box: Box; open: 'u+' | 'u-' | 'v+'; back: number[] }[] {
  const out: { box: Box; open: 'u+' | 'u-' | 'v+'; back: number[] }[] = [];
  for (const c of SQUARE.corridor) {
    out.push({ box: c.box, open: c.open, back: c.back });
    const [a, b, d, e] = c.back;
    out.push({ box: mirror(c.box), open: c.open === 'u+' ? 'u-' : c.open, back: [-a, b, -d, e] });
  }
  return out;
}

export const pavilionBoxes = (): Box[] => [SQUARE.pavilion.box, mirror(SQUARE.pavilion.box)];

export const groveBoxes = (): Box[] => {
  const out: Box[] = [];
  for (const [u0, u1] of SQUARE.groves.u) for (const [v0, v1] of SQUARE.groves.v) out.push([u0, u1, v0, v1], [-u1, -u0, v0, v1]);
  return out;
};

/** The raised square with its walkways, as a ring (u, v). */
export function plazaRing(): [number, number][] {
  const [mu0, mu1, mv0] = SQUARE.middle;
  const nb = SQUARE.north, c = SQUARE.corridor;
  const outer = c[0].box[0], turn = c[1].box[2], leg = c[2].box[0], legFoot = c[2].box[2];
  return [
    [mu0, mv0], [mu1, mv0], [mu1, legFoot], [-leg, legFoot], [-leg, turn], [-outer, turn], [-outer, nb[3]],
    [outer, nb[3]], [outer, turn], [leg, turn], [leg, legFoot], [mu0, legFoot],
  ];
}

/** Where the player may walk at the station (u, v): the square, the steps, the walk along the water, the platform. */
export function regionRing(s: StationData): [number, number][] {
  const { walk } = SQUARE;
  const [pw, po] = s.platform;
  const [mu0, mu1, mv0] = SQUARE.middle;
  // The raised square from the steps' east end round to their west end (plazaRing starts at their west end).
  const sq = plazaRing().slice(2);
  void mv0;
  return [
    [walk.u0, s.quay], [-pw, s.quay], [-pw, s.quay - po], [pw, s.quay - po], [pw, s.quay], [walk.u1, s.quay], [walk.u1, walk.v1],
    [mu1, walk.v1], ...sq, [mu0, walk.v1], [walk.u0, walk.v1],
  ];
}

const inRing = (u: number, v: number, r: [number, number][]) => {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ui, vi] = r[i], [uj, vj] = r[j];
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) inside = !inside;
  }
  return inside;
};
const inBox = (u: number, v: number, b: Box, pad = 0) => u >= b[0] - pad && u <= b[1] + pad && v >= b[2] - pad && v <= b[3] + pad;

/**
 * A walkable slab over the water or across a bank: an oriented box (centre, unit along, half length and width) whose
 * deck runs from h0 at its -hl end to h1 at its +hl end. The optional outline clips the box
 * to a plan polygon, as for the level, winding west corridor in 拙政园.
 */
export interface Platform { cx: number; cy: number; ux: number; uy: number; hl: number; hw: number; h0: number; h1: number; outline?: [number, number][] }

/** The landings' pontoons and gangways (ferry.ts draws them; Terrain stands people on them). */
export function dockPlatforms(s: StationData): Platform[] {
  const out: Platform[] = [];
  for (const d of s.docks) {
    out.push({ cx: d.x, cy: d.y, ux: Math.cos(d.a), uy: Math.sin(d.a), hl: d.l / 2, hw: d.w / 2, h0: STATION_Y.pontoon, h1: STATION_Y.pontoon });
    const [x0, y0, x1, y1] = d.g, L = Math.hypot(x1 - x0, y1 - y0);
    out.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, ux: (x1 - x0) / L, uy: (y1 - y0) / L, hl: L / 2, hw: 1.25, h0: STATION_Y.walk, h1: STATION_Y.pontoon });
  }
  return out;
}

/** Deck height of a platform at a map point, or null off it. */
export function platformHeight(p: Platform, x: number, y: number, pad = 0): number | null {
  const dx = x - p.cx, dy = y - p.cy;
  const a = dx * p.ux + dy * p.uy, b = -dx * p.uy + dy * p.ux;
  if (Math.abs(a) > p.hl + pad || Math.abs(b) > p.hw + pad) return null;
  if (p.outline && !inRing(x, y, p.outline)) return null;
  const t = Math.min(1, Math.max(0, (a + p.hl) / (2 * p.hl)));
  return p.h0 + (p.h1 - p.h0) * t;
}

/** 平门's platform out in front of its arches and the passages through them, paved in granite (station.ts): in the gate's frame (u along the wall, w out to the moat). */
export const GATE_PLATFORM: Box = [-17, 19, -7, 18];
/** Its paving's height (a little over the moat belt's lawn and path). */
export const GATE_PAVING = STATION_Y.walk + 0.03;

/** The square on the map: the frame, and what stands where for the terrain, walls and walkers. */
export class StationLayout {
  readonly frame: StationFrame;
  readonly platforms: Platform[];
  private readonly region: [number, number][];
  private readonly plaza: [number, number][];
  private travel=0;
  readonly stepPitch=plan.run/plan.steps;

  /** Vertical alignment and the tread under a standing foot use the same clock. */
  advance(dt:number) {
    this.travel=(this.travel+plan.belt*dt)%this.stepPitch;
  }
  stepOffset(end:number,side:number) {
    return (this.stepPitch+end*side*this.travel)%this.stepPitch;
  }
  onFlight(x:number,y:number){
    const [u,v]=this.frame.uv(x,y);
    const d=Math.min(v-plan.front,plan.back-v)-plan.lobby;
    return Math.abs(u)<plan.halfStairs && d>=-1.4 && d<=plan.run+1.4;
  }
  /** Speed along the station axis. The right-hand belt facing either hall ascends. */
  beltAt(x:number,y:number) {
    const [u,v]=this.frame.uv(x,y);
    if(Math.abs(Math.abs(u)-plan.track)>.855)return 0;
    const d=Math.min(v-plan.front,plan.back-v)-plan.lobby;
    return d>=-.36&&d<=plan.run+.36?Math.sign(u)*plan.belt:0;
  }

  constructor(readonly data: StationData, private readonly gate: StationFrame | null = null) {
    this.frame = stationFrame(data);
    this.platforms = dockPlatforms(data);
    this.region = regionRing(data);
    this.plaza = plazaRing();
  }

  static of(world: WorldData): StationLayout | null {
    if (!world.station) return null;
    // 平门 (its gate tower on the wall): the frame its landing's platform is laid in.
    const g = world.cityGates ?? [];
    let gate: StationFrame | null = null;
    for (let i = 0; i + 3 < g.length; i += 4) if (world.names[g[i + 3]] === '平门') gate = stationFrame({ ...world.station, o: [g[i], g[i + 1]], a: g[i + 2] });
    return new StationLayout(world.station, gate);
  }

  /** 平门's frame (u along the wall, w toward the moat), or null. */
  get gateFrame(): StationFrame | null {
    return this.gate;
  }

  /** Inside the square, the walk, the steps or the platform (not the landings: see onDock). */
  inRegion(x: number, y: number): boolean {
    const [u, v] = this.frame.uv(x, y);
    return inRing(u, v, this.region);
  }

  /** On a pontoon or gangway, and which landing (index into data.docks), or -1. */
  dockAt(x: number, y: number, pad = 0): number {
    for (let i = 0; i < this.platforms.length; i++) if (platformHeight(this.platforms[i], x, y, pad) !== null) return i >> 1;
    return -1;
  }

  /** Where the player may be at the station: the square and its walk, or a landing on its side of the moat (not 平门's). */
  contains(x: number, y: number): boolean {
    if (this.inRegion(x, y) || this.inHall(x,y)) return true;
    const d = this.dockAt(x, y, 0.3);
    return d >= 0 && this.data.docks[d].n !== '平门码头';
  }

  /**
   * Height of the square's paving where it is drawn above the ground (the raised square and its walkways, the steps,
   * the walk along the water and the platform), or null elsewhere (Terrain then takes the ground).
   */
  floorAt(x: number, y: number): number | null {
    if (this.gate) {
      const [gu, gw] = this.gate.uv(x, y);
      if (inBox(gu, gw, GATE_PLATFORM)) return GATE_PAVING;
    }
    const [u, v] = this.frame.uv(x, y);
    if (v >= plan.front-.02) return this.hallHeight(u,v) ?? (v <= plan.front && inRing(u, v, this.plaza) ? STATION_Y.plaza : null);
    const { walk, steps } = SQUARE;
    if (u < walk.u0 - 1 || u > walk.u1 + 1 || v < this.data.quay - this.data.platform[1] - 1 || v > SQUARE.north[3] + 1) return null;
    if (inRing(u, v, this.plaza)) return STATION_Y.plaza;
    if (Math.abs(u) <= steps.u && v >= steps.v0 && v <= steps.v1) {
      const k = Math.min(steps.n - 1, Math.floor(((v - steps.v0) / (steps.v1 - steps.v0)) * steps.n));
      return STATION_Y.walk + ((k + 1) * (STATION_Y.plaza - STATION_Y.walk)) / steps.n;
    }
    if (inRing(u, v, this.region)) return STATION_Y.walk;
    return null;
  }

  // At both ends the steps are the only connection to the upper hall.
  // No overlap in plan between the two levels. The player's regular step
  // collision, gravity and camera therefore keep working on the entire route.
  private hallHeight(u: number, v: number): number | null {
    const d = Math.min(v - plan.front, plan.back - v);
    if (d < -0.02) return null;
    if (d <= plan.lobby) return Math.abs(u)<=plan.halfLobby ? STATION_Y.plaza : null;
    if (d >= plan.lobby + plan.run)
      return Math.abs(u)<=plan.halfWaiting ? STATION_Y.plaza + plan.rise : null;
    if (Math.abs(u)>plan.halfStairs) return null;
    const offset=Math.abs(u)>3.91?this.stepOffset(v<(plan.front+plan.back)*.5?1:-1, Math.sign(u)):0;
    const tread=Math.ceil((d-plan.lobby-offset)/this.stepPitch)*this.stepPitch+offset;
    return STATION_Y.plaza + plan.rise*Math.min(1,Math.max(0,tread/plan.run));
  }
  inHall(x:number,y:number):boolean {
    const [u,v]=this.frame.uv(x,y);
    return this.hallHeight(u,v)!==null;
  }
  stairCamera(x:number,y:number,yaw:number){
    const [u,v]=this.frame.uv(x,y);
    if(Math.abs(u)>plan.halfStairs+.9)return;
    const s=v<150?1:-1,d=Math.min(v-plan.front,plan.back-v)-plan.lobby;
    const a=Math.max(0,Math.min(1,1+Math.min(d,plan.run-d)/5));
    if(a<=0)return;
    const facing=Math.cos(yaw-this.data.a)*s;
    // Keep the descending view above both handrails at the lower comb.
    return {amount:a*a*(3-2*a),range:3.27,pitch:.182-.212*facing};
  }
  ceilingAt(x:number,y:number):number|null {
    const [u,v]=this.frame.uv(x,y);
    if(Math.abs(u)<12.8&&Math.abs(v-plan.front+1.7)<2.85)return STATION_Y.plaza+2.93;
    if(this.hallHeight(u,v)===null)return null;
    return STATION_Y.plaza+19.2;
  }

  /** Inside a box of the frame. */
  inBox(x: number, y: number, b: Box, pad = 0): boolean {
    const [u, v] = this.frame.uv(x, y);
    return inBox(u, v, b, pad);
  }

  /** Along the square's own quay (its white balustrade, not the canal's railing), within `r` of it. */
  ownQuay(x: number, y: number, r = 2.5): boolean {
    const [u, v] = this.frame.uv(x, y);
    const { walk } = SQUARE, [pw, po] = this.data.platform, q = this.data.quay;
    if (u < walk.u0 - r || u > walk.u1 + r) return false;
    if (Math.abs(v - q) < r) return true;
    return Math.abs(u) < pw + r && v < q + r && v > q - po - r;
  }
}
