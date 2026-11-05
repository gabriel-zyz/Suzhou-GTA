import * as THREE from 'three';
import { deliveryBoxGeometry } from './models';
import { BODY, CHROME, DARK, KIND, beam, box, merge, mirrored, profile } from './parts';
import type { CycleKind } from './cycles';
import type { LoadFeel } from './rattle';

// What rides on the back of an e-bike (ISSUES V42), as the panoramas show them (乔司空巷 2019, 十全街 and 养育巷
// 2022): the delivery riders' insulated box; a plastic top case (尾箱) bolted to a plate on the rack, black most
// often, white, red or grey, a red reflector across its back; now and then a cardboard carton held down with two
// bungee cords. Each is built standing on its foot: the middle of its underside on the rack (CycleKind.rack), so it
// rocks about there (rattle.ts boxMatrix) as the bike shakes and the rider speeds up, brakes and swerves.

export const Load = { None: 0, Delivery: 1, Case: 2, Carton: 3 } as const;
export type Load = (typeof Load)[keyof typeof Load];

/**
 * How each rocks on the rack (rattle.ts): the delivery box strapped by its foot rocks freely; a top case bolted to its
 * plate only flexes a little (stiffer, sooner still, less far); a carton under bungee cords rocks the most.
 */
export const LOAD_FEEL: Record<Load, LoadFeel | null> = {
  [Load.None]: null,
  [Load.Delivery]: { hz: 3.6, damping: 0.25, arm: 0.35, max: 0.1 },
  [Load.Case]: { hz: 6, damping: 0.3, arm: 0.25, max: 0.05 },
  [Load.Carton]: { hz: 2.8, damping: 0.2, arm: 0.28, max: 0.12 },
};

/** Top cases' shells, black the most (养育巷 2022), then white, red (乔司空巷 2019), grey; as a share each. */
const CASE_COLORS: [string, number][] = [['#1c1d20', 0.55], ['#e8e8e3', 0.2], ['#a8262a', 0.15], ['#8a8f94', 0.1]];
/** A carton's cardboard. */
const CARDBOARD = '#b4874f';

/**
 * What a bike or scooter of `kind` carries (and its colour, a top case's), by `rnd`: a top case on its share of them
 * (CycleKind.cases), a carton on a few ridden ones (`ridden`), nothing on the rest or without a rack.
 */
export function pickLoad(kind: CycleKind, rnd: () => number, ridden: boolean): [Load, string | null] {
  if (!kind.rack) return [Load.None, null];
  const r = rnd();
  if (r < (kind.cases ?? 0)) {
    let c = rnd();
    for (const [color, share] of CASE_COLORS) if ((c -= share) < 0) return [Load.Case, color];
    return [Load.Case, CASE_COLORS[0][0]];
  }
  if (ridden && r < (kind.cases ?? 0) + 0.04) return [Load.Carton, CARDBOARD];
  return [Load.None, null];
}

const geometries = new Map<string, THREE.BufferGeometry>();

/**
 * Load `load` on its foot (the middle of its underside at the origin, its back towards -z). The paint (BODY) takes
 * the vehicle material's colour (the instance's, a top case's or a delivery box's); with `color` it is that colour
 * instead, for a batch of parked bikes painted in their own.
 */
export function loadGeometry(load: Load, color?: string): THREE.BufferGeometry {
  const key = `${load}:${color ?? ''}`;
  let g = geometries.get(key);
  if (g) return g;
  const paint = color ?? BODY;
  if (load === Load.Delivery) {
    // (models.ts has it in the step-through's frame, its foot 0.92 up and 0.8 back.)
    g = deliveryBoxGeometry().clone().translate(0, -0.92, 0.8);
    if (color) recolour(g, color);
  } else if (load === Load.Case) {
    // A rounded shell 40 x 30 x 36 cm on a black plate: the lower half and the domed lid, the seam between, the
    // reflector across the back, the lock.
    const b = 0.025;
    g = merge([
      box(0.32, 0.025, 0.28, DARK, 0, 0.012, 0),
      profile([[-0.165 + b, 0.025 + b], [0.15 - b, 0.025 + b], [0.17 - b, 0.06], [0.17 - b, 0.165], [-0.17 + b, 0.165], [-0.17 + b, 0.05]], 0.4, paint, 0, b),
      profile([[-0.17 + b, 0.172], [0.17 - b, 0.172], [0.16 - b, 0.24 - b], [0.1, 0.3 - b], [-0.1, 0.3 - b], [-0.16 + b, 0.245 - b]], 0.39, paint, 0, b),
      box(0.41, 0.012, 0.35, DARK, 0, 0.168, 0),
      box(0.26, 0.035, 0.012, '#8e1a1e', 0, 0.11, -0.177),
      box(0.05, 0.025, 0.01, CHROME, 0, 0.2, -0.172, KIND.chrome),
    ]);
  } else {
    // A carton: the cardboard, tape along the top, a printed mark, two bungee cords over it front to back.
    const w = 0.42, h = 0.3, d = 0.36;
    g = merge([
      box(w, h, d, color ?? CARDBOARD, 0, h / 2, 0),
      box(w + 0.004, 0.004, 0.06, '#cfa96f', 0, h + 0.002, 0),
      box(0.004, 0.09, 0.12, '#5b4634', w / 2 + 0.002, h * 0.6, 0.05),
      ...mirrored((s) => {
        const x = s * 0.11, cord = s > 0 ? '#b8322a' : DARK;
        return [beam([x, 0, d / 2 + 0.01], [x, h + 0.01, d / 2 + 0.01], 0.012, 0.012, cord), beam([x, h + 0.01, d / 2 + 0.01], [x, h + 0.01, -d / 2 - 0.01], 0.012, 0.012, cord), beam([x, h + 0.01, -d / 2 - 0.01], [x, 0, -d / 2 - 0.01], 0.012, 0.012, cord)];
      }),
    ]);
  }
  geometries.set(key, g);
  return g;
}

/** The paint of a geometry turned to `color`, kept as trim (not painted again by the instance). */
function recolour(g: THREE.BufferGeometry, color: string): void {
  const c = new THREE.Color(color), paint = g.getAttribute('aPaint'), col = g.getAttribute('color'), kind = g.getAttribute('aKind');
  for (let i = 0; i < paint.count; i++) {
    if (!paint.getX(i)) continue;
    col.setXYZ(i, c.r, c.g, c.b);
    paint.setX(i, 0);
    kind.setX(i, KIND.trim);
  }
}
