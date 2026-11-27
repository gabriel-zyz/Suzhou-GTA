import * as THREE from 'three';
import type { CarShape } from './cars';
import { BODY, CABIN, DARK, KIND } from './parts';

// A car's doors, bonnet and boot lid as parts of their own (the user 11-27: "车门打开时会变成方形"). A door opened by
// hand (ISSUES P29) or knocked loose (V16) is taken out of the body by the shader and drawn again on its hinge. What
// was drawn there used to be a flat slab with a square window frame; now it is that very piece of the body: the
// triangles of the body the car is drawn with (the ordinary one or the fine one, V49) cut to the region the shader
// takes out, so the skin's curve, the crease, the handle in its cup, the mirror, the window's frame along the pillar
// and the roof are what they were shut, and at no angle it lies exactly where the body had it. Behind the skin a
// lining a hand's breadth in and a rim round every edge give it its thickness.
//
// The region is said once, here: PANEL_GLSL is the shader's test (models.ts), `regions` the same for the cutter.

/** The panels, as bits of WreckLook.look x: the bonnet, the left front and rear doors, the right front and rear, the boot lid. */
export const BONNET = 1, LEFT_FRONT = 2, LEFT_REAR = 4, RIGHT_FRONT = 8, RIGHT_REAR = 16, BOOT = 32;

/**
 * The cut's numbers (m). A door: `doorIn` in from the half width below the window line, `frameIn` in from the leaning
 * glasshouse above it; from `sill` under the sill to `head` under the top of the side windows. Above the window line
 * a door is its window's frame and no more: what lies `edge` or more inside the glasshouse's outline (the rear
 * screen's line, the roof's, the windscreen's; uFrame), so the pillar beyond the window and the roof's edge stay on
 * the car (a rear door's frame carried a slab of the rear pillar and the roof's edge out with it, like a wing); but
 * what stands `out` or more off the side (the mirror) goes with the door whole. A lid: what faces up (its normal's y over
 * `lidUp`) no lower than `bonnetDrop` (`bootDrop`) under the window line.
 */
export const CUT = { doorIn: 0.13, frameIn: 0.05, sill: 0.02, head: 0.04, edge: 0.015, out: 0.02, lidUp: 0.3, bonnetDrop: 0.3, bootDrop: 0.28 };

const f = (n: number) => n.toFixed(4);

/**
 * The shader's side of it: whether the point `o` of the body (its own space; `ny` its normal's y) belongs to a panel
 * that `lost` says is open or gone. uShape: half width, sill, window line, top of the side windows. uDoorZ: the
 * doors' shut lines back to front, and the bonnet's across the cowl. uBoot: the boot lid's line across the deck, the
 * glasshouse's lean, the profile's top, the roof's crown. uLid: the bonnet's line across the nose and its half
 * width, the boot lid's across the tail and its half width. uFrame: the glasshouse's outline, three lines (z, y: how
 * far inside each a point is, n.z * z + n.y * y - c), and in a fourth's x how far back a rear door's window frame reaches.
 */
export const PANEL_GLSL = `
bool panelGone(vec3 o, float ny, float kind, float lost) {
  if (lost < 0.5) return false;
  // (A lid is the panelling that faces up, and a word painted on it: not the tops of the lamps let into the nose and the tail.)
  bool up = ny > ${f(CUT.lidUp)} && (kind < 1.5 || abs(kind - ${f(KIND.sign)}) < 0.5);
  if (up && mod(lost, 2.0) > 0.5 && o.z > uDoorZ.w && o.z < uLid.x && abs(o.x) < uLid.y && o.y > uShape.z - ${f(CUT.bonnetDrop)}) return true;
  if (up && mod(floor(lost / 32.0), 2.0) > 0.5 && o.z < uBoot.x && o.z > uLid.z && abs(o.x) < uLid.w && o.y > uShape.z - ${f(CUT.bootDrop)}) return true;
  bool over = o.y > uShape.z;
  float inX = over ? uShape.x * (1.0 - uBoot.y * smoothstep(uShape.z, uBoot.z, o.y + uBoot.w)) - ${f(CUT.frameIn)} : uShape.x - ${f(CUT.doorIn)};
  bool framed = true;
  if (over && abs(o.x) < uShape.x + ${f(CUT.out)}) {
    float yy = o.y + uBoot.w;
    for (int i = 0; i < 3; i++) if (uFrame[i].x * o.z + uFrame[i].y * yy - uFrame[i].z < ${f(CUT.edge)}) framed = false;
  }
  if (framed && abs(o.x) > inX && o.y > uShape.y - ${f(CUT.sill)} && o.y < uShape.w - ${f(CUT.head)}) {
    float fb = o.x > 0.0 ? 2.0 : 8.0;
    if (o.z > uDoorZ.y && o.z < uDoorZ.z && mod(floor(lost / fb), 2.0) > 0.5) return true;
    if (o.z > (over ? uFrame[3].x : uDoorZ.x) && o.z < uDoorZ.y && mod(floor(lost / (fb * 2.0)), 2.0) > 0.5) return true;
  }
  return false;
}
`;

/** What a vertex is to the cutter: where it is, its normal's y and what it is of (parts.ts KIND). */
type At = (x: number, y: number, z: number, ny: number, kind: number) => number;

/** A convex piece of a panel's region: inside where every one of these is positive. */
type Region = At[];

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / Math.max(1e-6, b - a))); return t * t * (3 - 2 * t); };

/** Where panel `bit` hangs from on a car of shape `sh` (its hinge; the body's own space). */
export function hingeOf(sh: CarShape, bit: number): THREE.Vector3 | null {
  if (bit === BONNET) return sh.bonnet ? new THREE.Vector3(0, sh.bonnet[1], sh.bonnet[0]) : null;
  if (bit === BOOT) return sh.boot ? new THREE.Vector3(0, sh.boot[1], sh.boot[0]) : null;
  if (!sh.doors) return null;
  const side = bit === LEFT_FRONT || bit === LEFT_REAR ? 1 : -1, front = bit === LEFT_FRONT || bit === RIGHT_FRONT;
  return new THREE.Vector3(side * sh.half, 0, front ? sh.doors[2] : sh.doors[1]);
}

/** A lid is of the body's panelling (paint, trim) and what is painted on it. */
const lidKind: At = (_x, _y, _z, _ny, kind) => (kind === KIND.paint || kind === KIND.trim || kind === KIND.sign ? 1 : -1);

/** The region of panel `bit`, as PANEL_GLSL has it: the pieces it is made of. Empty: the car has no such panel. */
export function regions(sh: CarShape, bit: number): Region[] {
  if (bit === BONNET) {
    const lid = sh.lids.bonnet;
    if (!lid) return [];
    return [[lidKind, (_x, _y, _z, ny) => ny - CUT.lidUp, (_x, _y, z) => z - lid[0], (_x, _y, z) => lid[1] - z, (x) => lid[2] - x, (x) => lid[2] + x, (_x, y) => y - (sh.belt - CUT.bonnetDrop)]];
  }
  if (bit === BOOT) {
    const lid = sh.lids.boot;
    if (!lid) return [];
    return [[lidKind, (_x, _y, _z, ny) => ny - CUT.lidUp, (_x, _y, z) => lid[0] - z, (_x, _y, z) => z - lid[1], (x) => lid[2] - x, (x) => lid[2] + x, (_x, y) => y - (sh.belt - CUT.bootDrop)]];
  }
  if (!sh.doors) return [];
  const s = bit === LEFT_FRONT || bit === LEFT_REAR ? 1 : -1, front = bit === LEFT_FRONT || bit === RIGHT_FRONT;
  const [z0, z1, z2] = sh.doors, za = front ? z1 : z0, zb = front ? z2 : z1;
  if (zb - za < 0.05) return [];
  const [lean, ptop, crown] = sh.lean;
  const frame = (y: number) => sh.half * (1 - lean * smooth(sh.belt, ptop, y + crown)) - CUT.frameIn;
  const lines: Region = sh.frame.map(([nz, ny, c]): At => (_x, y, z) => nz * z + ny * (y + crown) - c - CUT.edge);
  const zu = front ? za : sh.rearFrame;
  const box: Region = [(_x, y) => y - sh.belt, (_x, y) => sh.top - CUT.head - y, (_x, _y, z) => z - zu, (_x, _y, z) => zb - z];
  return [
    [(x) => s * x - (sh.half - CUT.doorIn), (_x, y) => y - (sh.sill - CUT.sill), (_x, y) => sh.belt - y, (_x, y) => sh.top - CUT.head - y, (_x, _y, z) => z - za, (_x, _y, z) => zb - z],
    // The window's frame, inside the glasshouse's outline; and what stands off the side there (the mirror).
    [(x, y) => s * x - frame(y), (x) => sh.half + CUT.out - s * x, ...box, ...lines],
    [(x) => s * x - (sh.half + CUT.out), ...box],
  ];
}

/** Whether a point of the body is in panel `bit`'s region (the checks: the same test as the shader's, point by point). */
export function inPanel(sh: CarShape, bit: number, x: number, y: number, z: number, ny: number, kind: number = KIND.paint): boolean {
  return regions(sh, bit).some((r) => r.every((at) => at(x, y, z, ny, kind) > 0));
}

/** A geometry's triangles as flat records (every attribute of every corner, one after another), and how to read them. */
interface Soup { names: string[]; sizes: number[]; stride: number; pos: number; nor: number; kind: number; paint: number; color: number; tris: Float32Array[][] }

function layoutOf(g: THREE.BufferGeometry): Omit<Soup, 'tris'> {
  const names = Object.keys(g.attributes), sizes = names.map((n) => g.getAttribute(n).itemSize);
  const offs: number[] = [];
  let stride = 0;
  for (const sz of sizes) { offs.push(stride); stride += sz; }
  const off = (n: string) => (names.includes(n) ? offs[names.indexOf(n)] : -1);
  return { names, sizes, stride, pos: off('position'), nor: off('normal'), kind: off('aKind'), paint: off('aPaint'), color: off('color') };
}

/** A convex polygon of records cut to where `at` is positive (the cut's new corners blended from their neighbours'). */
function clipTo(poly: Float32Array[], at: At, L: Omit<Soup, 'tris'>): Float32Array[] {
  const d = poly.map((v) => at(v[L.pos], v[L.pos + 1], v[L.pos + 2], L.nor >= 0 ? v[L.nor + 1] : 1, L.kind >= 0 ? v[L.kind] : KIND.paint));
  if (d.every((x) => x >= 0)) return poly;
  if (d.every((x) => x <= 0)) return [];
  const out: Float32Array[] = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length, a = poly[i], b = poly[j];
    if (d[i] >= 0) out.push(a);
    if ((d[i] > 0 && d[j] < 0) || (d[i] < 0 && d[j] > 0)) {
      const t = d[i] / (d[i] - d[j]), v = new Float32Array(L.stride);
      for (let k = 0; k < L.stride; k++) v[k] = a[k] + (b[k] - a[k]) * t;
      out.push(v);
    }
  }
  return out;
}

/** The triangles of `g` inside any of `pieces`, cut to them. */
function cut(g: THREE.BufferGeometry, pieces: Region[]): Soup {
  const L = layoutOf(g), tris: Float32Array[][] = [];
  const attrs = L.names.map((n) => g.getAttribute(n)), index = g.index;
  const n = index ? index.count : attrs[0].count;
  const corner = (i: number): Float32Array => {
    const v = new Float32Array(L.stride), at = index ? index.getX(i) : i;
    let o = 0;
    attrs.forEach((a, k) => { for (let c = 0; c < L.sizes[k]; c++) v[o++] = a.getComponent(at, c); });
    return v;
  };
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), kinds = g.getAttribute('aKind');
  for (let i = 0; i + 2 < n; i += 3) {
    const ids = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    let tri: Float32Array[] | null = null;
    for (const piece of pieces) {
      // (Most of the body is nowhere near: out on the far side of any one plane, all three corners.)
      if (piece.some((at) => ids.every((id) => at(pos.getX(id), pos.getY(id), pos.getZ(id), nor ? nor.getY(id) : 1, kinds ? kinds.getX(id) : KIND.paint) <= 0))) continue;
      tri ??= [corner(i), corner(i + 1), corner(i + 2)];
      let poly = tri;
      for (const at of piece) { poly = clipTo(poly, at, L); if (poly.length < 3) break; }
      for (let k = 1; k + 1 < poly.length; k++) tris.push([poly[0], poly[k], poly[k + 1]]);
    }
  }
  return { ...L, tris };
}

const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpN = new THREE.Vector3();
/** The way a triangle of records faces (by its winding). */
function faceOf(t: Float32Array[], p: number, out: THREE.Vector3): THREE.Vector3 {
  tmpA.set(t[1][p] - t[0][p], t[1][p + 1] - t[0][p + 1], t[1][p + 2] - t[0][p + 2]);
  tmpB.set(t[2][p] - t[0][p], t[2][p + 1] - t[0][p + 1], t[2][p + 2] - t[0][p + 2]);
  return out.crossVectors(tmpA, tmpB).normalize();
}

/** A hanging panel: its geometry about its hinge, the window that goes with a door (null: none), and the hinge (the body's own space). */
export interface Panel { skin: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; origin: THREE.Vector3; /** Triangles of the body's own in it (the rest are its lining and rims). */ own: number }

/** How thick a door is below the window line and round its window, and a lid (m). */
const THICK = { door: 0.055, frame: 0.028, lid: 0.022 };

function geometryOf(S: Soup, tris: Float32Array[][], origin: THREE.Vector3): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  S.names.forEach((name, k) => {
    const size = S.sizes[k], off = S.names.slice(0, k).reduce((s, _n, i) => s + S.sizes[i], 0);
    const a = new Float32Array(tris.length * 3 * size);
    let o = 0;
    for (const t of tris) for (const v of t) for (let c = 0; c < size; c++) a[o++] = v[off + c] - (name === 'position' ? origin.getComponent(c) : 0);
    g.setAttribute(name, new THREE.BufferAttribute(a, size));
  });
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

const cache = new WeakMap<THREE.BufferGeometry, Map<number, Panel | null>>();

/**
 * Panel `bit` of a car of shape `sh`, cut out of the body it is drawn with (`body`; `glass` its windows): about its
 * hinge, so that hung there unturned it is where the body had it. Made once for each body. Null: no such panel.
 */
export function panelOf(body: THREE.BufferGeometry, glass: THREE.BufferGeometry | null, sh: CarShape, bit: number): Panel | null {
  let made = cache.get(body);
  if (!made) cache.set(body, (made = new Map()));
  if (made.has(bit)) return made.get(bit)!;
  const pieces = regions(sh, bit), origin = hingeOf(sh, bit);
  let panel: Panel | null = null;
  if (pieces.length && origin) {
    const S = cut(body, pieces);
    if (S.tris.length) {
      const lid = bit === BONNET || bit === BOOT, side = bit === LEFT_FRONT || bit === LEFT_REAR ? 1 : -1;
      // Which way is out of it, and how far in its other face lies at a height.
      const out = lid ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(side, 0, 0);
      const deep = (y: number) => (lid ? THICK.lid : THICK.frame + (THICK.door - THICK.frame) * (1 - smooth(sh.belt - 0.07, sh.belt - 0.01, y)));
      const p = S.pos, tris = [...S.tris], own = tris.length;
      const cabin = new THREE.Color(CABIN), dark = new THREE.Color(DARK), paint = new THREE.Color(BODY), black = new THREE.Color('#050506');
      /** A record moved in to the panel's other face, facing `n`, in colour `c` of `kind`. */
      const inner = (v: Float32Array, n: THREE.Vector3, c: THREE.Color, kind: number, isPaint: boolean, move = true): Float32Array => {
        const w = new Float32Array(v);
        if (move) { const d = deep(v[p + 1]); w[p] -= out.x * d; w[p + 1] -= out.y * d; }
        if (S.nor >= 0) { w[S.nor] = n.x; w[S.nor + 1] = n.y; w[S.nor + 2] = n.z; }
        if (S.color >= 0) { w[S.color] = c.r; w[S.color + 1] = c.g; w[S.color + 2] = c.b; }
        if (S.kind >= 0) w[S.kind] = kind;
        if (S.paint >= 0) w[S.paint] = isPaint ? 1 : 0;
        return w;
      };
      // Its skin: what of it faces out and is the body's own panelling (not the cabin's lining, nor the lamps).
      const skin = S.tris.filter((t) => {
        const k = S.kind >= 0 ? t[0][S.kind] : KIND.paint;
        return (k === KIND.paint || k === KIND.trim || k === KIND.chrome) && faceOf(t, p, tmpN).dot(out) > 0.25;
      });
      const back = out.clone().negate();
      // (From the window line up: the side's top edge sits the roof's crown under the line the numbers give.)
      const over = (v: Float32Array) => !lid && v[p + 1] > sh.belt - sh.lean[2] - 0.012;
      // The lining: the skin again a door's thickness in, facing the other way (the card inside a door, dark round its window; under a lid dark).
      for (const t of skin) {
        const up = over(t[0]) && over(t[1]) && over(t[2]);
        const c = lid || up ? dark : cabin, kind = lid || up ? KIND.trim : KIND.cabin;
        tris.push([inner(t[0], back, c, kind, false), inner(t[2], back, c, kind, false), inner(t[1], back, c, kind, false)]);
      }
      // The rims: every edge of the skin with nothing beyond it, joined to the lining (in the paint, as a door's edge is; black round the window).
      const key = (v: Float32Array) => `${Math.round(v[p] * 5000)},${Math.round(v[p + 1] * 5000)},${Math.round(v[p + 2] * 5000)}`;
      const edges = new Map<string, number>();
      for (const t of skin) for (let i = 0; i < 3; i++) { const a = key(t[i]), b = key(t[(i + 1) % 3]); if (a !== b) { const e = a < b ? `${a}|${b}` : `${b}|${a}`; edges.set(e, (edges.get(e) ?? 0) + 1); } }
      const open: [Float32Array, Float32Array][] = [];
      for (const t of skin) for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3], ka = key(a), kb = key(b);
        if (ka !== kb && edges.get(ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`) === 1) open.push([a, b]);
      }
      // (The seams inside the skin, where one piece's edge runs along several of its neighbour's (the lower side against
      // the glasshouse along the window line), are open edges too: an edge whose middle lies on another open edge has
      // skin beyond it. Light shows through such a seam at the points where the two sides' corners do not meet: with the
      // sky or the road behind an open door, a row of bright dots along the window line. Their rims are black, as the
      // cabin behind the same seam is while the door is shut.)
      const onEdge = (px: number, py: number, pz: number, [a, b]: [Float32Array, Float32Array]) => {
        const ex = b[p] - a[p], ey = b[p + 1] - a[p + 1], ez = b[p + 2] - a[p + 2], l2 = ex * ex + ey * ey + ez * ez;
        const t = Math.min(1, Math.max(0, ((px - a[p]) * ex + (py - a[p + 1]) * ey + (pz - a[p + 2]) * ez) / l2));
        return Math.abs(a[p] + ex * t - px) + Math.abs(a[p + 1] + ey * t - py) + Math.abs(a[p + 2] + ez * t - pz) < 1.5e-3;
      };
      const mids = open.map(([a, b]) => [(a[p] + b[p]) / 2, (a[p + 1] + b[p + 1]) / 2, (a[p + 2] + b[p + 2]) / 2]);
      const seam = open.map((_e, k) => open.some((f, m) => m !== k && onEdge(mids[k][0], mids[k][1], mids[k][2], f)));
      const n = new THREE.Vector3();
      open.forEach(([a, b], k) => {
        // Out from the edge: across it, away from the triangle it belongs to.
        n.set(b[p] - a[p], b[p + 1] - a[p + 1], b[p + 2] - a[p + 2]).cross(out).normalize();
        // (A lid's edge is its underside's dark all round: in the paint the rim's facets, each lit its own way and some
        // of them seams', read as a band of pale and dark blocks along the lid's edge.)
        const up = lid || seam[k] || (over(a) && over(b)), c = lid ? dark : up ? black : paint, kind = up ? KIND.trim : KIND.paint;
        const a0 = inner(a, n, c, kind, !up, false), b0 = inner(b, n, c, kind, !up, false), a1 = inner(a, n, c, kind, !up), b1 = inner(b, n, c, kind, !up);
        tris.push([a0, a1, b1], [a0, b1, b0]);
      });
      // On a door's card an armrest with a pull in it and a pocket along the bottom (boxes in the cabin's colours), so it
      // reads as the inside of a door and not a blank board.
      if (!lid) {
        const [z0, z1, z2] = sh.doors!, front = bit === LEFT_FRONT || bit === RIGHT_FRONT, za = front ? z1 : z0, zb = front ? z2 : z1, len = zb - za;
        const face = side * (sh.half - 0.03 - THICK.door);
        const put = (w: number, h: number, d: number, color: string, y: number, z: number, kind: number) => {
          const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(face - side * w / 2, y, z);
          const gp = g.getAttribute('position'), gn = g.getAttribute('normal'), c = new THREE.Color(color);
          for (let i = 0; i + 2 < gp.count; i += 3) tris.push([0, 1, 2].map((k) => {
            const v = new Float32Array(S.stride);
            v[p] = gp.getX(i + k); v[p + 1] = gp.getY(i + k); v[p + 2] = gp.getZ(i + k);
            if (S.nor >= 0) { v[S.nor] = gn.getX(i + k); v[S.nor + 1] = gn.getY(i + k); v[S.nor + 2] = gn.getZ(i + k); }
            if (S.color >= 0) { v[S.color] = c.r; v[S.color + 1] = c.g; v[S.color + 2] = c.b; }
            if (S.kind >= 0) v[S.kind] = kind;
            const hy = S.names.indexOf('aHy');
            if (hy >= 0) v[S.names.slice(0, hy).reduce((n2, _n, q) => n2 + S.sizes[q], 0)] = 0.5;
            return v;
          }));
        };
        if (len > 0.5 && sh.belt - sh.sill > 0.4) {
          const mid = (za + zb) / 2, ay = sh.belt - 0.2;
          put(0.06, 0.05, len * 0.62, '#3a3c40', ay, mid - len * 0.04, KIND.cabin);
          put(0.018, 0.022, 0.13, '#8a8d92', ay + 0.036, mid + len * 0.12, KIND.chrome);
          put(0.035, 0.11, len * 0.5, '#202124', sh.sill + 0.16, mid, KIND.cabin);
        }
      }
      // A door's window, cut from the car's glass the same way.
      let pane: THREE.BufferGeometry | null = null;
      if (!lid && glass && glass.getAttribute('position')?.count) {
        const G = cut(glass, [pieces[1]]);
        if (G.tris.length) pane = geometryOf(G, G.tris, origin);
      }
      panel = { skin: geometryOf(S, tris, origin), glass: pane, origin, own };
    }
  }
  made.set(bit, panel);
  return panel;
}

/** A lid's shut line as a groove (m): half across its floor, half across at its lips, how deep (the doors' are the same, shell.ts GROOVE). */
const GROOVE = [0.002, 0.0045, 0.007];

/** A crease folded into a bonnet (m): half across its crest, half across at its feet, how high. */
const RIDGE = [0.0015, 0.03, 0.0045];

/**
 * The lids' shut lines cut into a fine body as grooves (ISSUES V49: they were lines drawn on it), along the very
 * planes the lids are cut out by (`regions`): the paint on top is split along each line's lips and floor, the floor
 * sunk and blackened, the walls turned to face across. `g` unindexed; a new geometry.
 */
export function carveLids(g: THREE.BufferGeometry, sh: Pick<CarShape, 'belt' | 'lids'>, ridges: number[] = []): THREE.BufferGeometry {
  // Each line: how far a point is across it, whether it is along its run; half across its floor and at its lips, how deep (a ridge: how high, negative).
  const lines: { d: (x: number, z: number) => number; on: (x: number, z: number) => boolean; across: THREE.Vector3; low: number; g0: number; g1: number; deep: number }[] = [];
  const add = (lid: [number, number, number] | null, low: number) => {
    if (!lid || Math.abs(lid[1]) > 50) return;
    const groove = { low, g0: GROOVE[0], g1: GROOVE[1], deep: GROOVE[2] };
    const za = Math.min(lid[0], lid[1]) - GROOVE[1], zb = Math.max(lid[0], lid[1]) + GROOVE[1], X = lid[2] + GROOVE[1];
    for (const s of [1, -1]) lines.push({ d: (x) => s * x - lid[2], on: (_x, z) => z > za && z < zb, across: new THREE.Vector3(s, 0, 0), ...groove });
    for (const z0 of [lid[0], lid[1]]) lines.push({ d: (_x, z) => z - z0, on: (x) => Math.abs(x) < X, across: new THREE.Vector3(0, 0, 1), ...groove });
  };
  add(sh.lids.bonnet, sh.belt - CUT.bonnetDrop);
  add(sh.lids.boot, sh.belt - CUT.bootDrop);
  // The bonnet's creases (`ridges`: where across it, as shares of its half width): low folds running back from the nose, fading out at their ends.
  const bonnet = sh.lids.bonnet;
  if (bonnet && Math.abs(bonnet[1]) < 50) for (const r of ridges) {
    const za = bonnet[0] + 0.06, zb = bonnet[1] - 0.04;
    lines.push({ d: (x) => x - r * bonnet[2], on: (_x, z) => z > za && z < zb, across: new THREE.Vector3(1, 0, 0), low: sh.belt - CUT.bonnetDrop, g0: RIDGE[0], g1: RIDGE[1], deep: -RIDGE[2] });
  }
  if (!lines.length) return g;
  const L = layoutOf(g), p = L.pos, attrs = L.names.map((n) => g.getAttribute(n)), count = attrs[0].count;
  const corner = (i: number): Float32Array => {
    const v = new Float32Array(L.stride);
    let o = 0;
    attrs.forEach((a, k) => { for (let c = 0; c < L.sizes[k]; c++) v[o++] = a.getComponent(i, c); });
    return v;
  };
  type Line = (typeof lines)[number];
  const dip = (l: Line, d: number) => 1 - Math.min(1, Math.max(0, (Math.abs(d) - l.g0) / (l.g1 - l.g0)));
  const dark = new THREE.Color(DARK), out: Float32Array[] = [];
  const n3 = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    const tri = [corner(i), corner(i + 1), corner(i + 2)];
    // Only the paint that faces up, where a lid is.
    const hit = L.kind >= 0 && tri[0][L.kind] === KIND.paint ? lines.filter((l) => tri.some((v) => v[L.nor + 1] > CUT.lidUp && v[p + 1] > l.low && l.on(v[p], v[p + 2])) && !(tri.every((v) => l.d(v[p], v[p + 2]) > l.g1) || tri.every((v) => l.d(v[p], v[p + 2]) < -l.g1))) : [];
    if (!hit.length) { out.push(...tri); continue; }
    let polys: Float32Array[][] = [tri];
    for (const l of hit) for (const c of [-l.g1, -l.g0, l.g0, l.g1]) {
      polys = polys.flatMap((q) => [clipTo(q, (x, _y, z) => l.d(x, z) - c, L), clipTo(q, (x, _y, z) => c - l.d(x, z), L)].filter((r) => r.length >= 3));
    }
    for (const q of polys) for (let k = 1; k + 1 < q.length; k++) {
      const t = [q[0], q[k], q[k + 1]].map((v) => new Float32Array(v));
      const cx = (t[0][p] + t[1][p] + t[2][p]) / 3, cz = (t[0][p + 2] + t[1][p + 2] + t[2][p + 2]) / 3;
      // Where this piece lies across a line: on a groove's floor, on a wall, or beside it.
      let floor = false, wall: THREE.Vector3 | null = null;
      for (const l of hit) {
        if (!l.on(cx, cz)) continue;
        const d = l.d(cx, cz);
        if (Math.abs(d) < l.g0) floor = floor || l.deep > 0;
        else if (Math.abs(d) < l.g1) wall = n3.copy(l.across).multiplyScalar((-Math.sign(d) * l.deep) / (l.g1 - l.g0)).clone();
      }
      // Each corner sunk by how far into a groove it is (fading out where the skin turns down, so nothing tears).
      const sunk = t.map((v) => {
        let s = 0;
        for (const l of hit) if (l.on(v[p], v[p + 2]) && v[p + 1] > l.low) { const k2 = dip(l, l.d(v[p], v[p + 2])) * l.deep; if (Math.abs(k2) > Math.abs(s)) s = k2; }
        return s * smooth(CUT.lidUp, CUT.lidUp + 0.2, v[L.nor + 1]);
      });
      t.forEach((v, k2) => {
        const nx = v[L.nor], ny = v[L.nor + 1], nz = v[L.nor + 2];
        v[p] -= nx * sunk[k2]; v[p + 1] -= ny * sunk[k2]; v[p + 2] -= nz * sunk[k2];
        if (floor && L.color >= 0) { v[L.color] = dark.r; v[L.color + 1] = dark.g; v[L.color + 2] = dark.b; }
        if (floor && L.paint >= 0) v[L.paint] = 0;
        if (floor && L.kind >= 0) v[L.kind] = KIND.trim;
        if (wall && !floor) { n3.set(nx + wall.x, ny + wall.y, nz + wall.z).normalize(); v[L.nor] = n3.x; v[L.nor + 1] = n3.y; v[L.nor + 2] = n3.z; }
      });
      out.push(...t);
    }
  }
  const made = new THREE.BufferGeometry();
  L.names.forEach((name, k) => {
    const size = L.sizes[k], off = L.sizes.slice(0, k).reduce((s, x) => s + x, 0), a = new Float32Array(out.length * size);
    let o = 0;
    for (const v of out) for (let c = 0; c < size; c++) a[o++] = v[off + c];
    made.setAttribute(name, new THREE.BufferAttribute(a, size));
  });
  made.boundingBox = g.boundingBox;
  made.boundingSphere = g.boundingSphere;
  return made;
}
