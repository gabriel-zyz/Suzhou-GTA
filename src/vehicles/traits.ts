// A car's own little differences (ISSUES V21), packed into one number the shaders read
// (models.ts vehicleMaterial, vehicleGlassMaterial): how worn it is, its plates, how dark its
// windows are, and which of the eight things a car may carry it has (shell.ts prop slots: the
// stickers in the windscreen, a learner's sign, a charm on the mirror, bags on the back seat,
// tissues on the shelf, a backpack, a phone on the dash; a bus its advert and route, and how far
// its doors are open). Parked cars carry it in their batch colour's alpha, traffic per instance
// (aTrait), a single car in a uniform.

/** What the number holds. */
export interface Traits {
  /** 0 new .. 7 old and tired. */
  age: number;
  /** Green plates (a new-energy car): the shader letters them so and takes the tailpipe off. */
  green: boolean;
  /** Window film: 0 clear, 1 light, 2 the back windows dark (privacy glass), 3 all but the windscreen dark. */
  tint: number;
  /** The prop slots it has (bit per slot). */
  props: number;
  /** Someone in the back (a taxi with a fare: its roof sign shows an advert, not 空车). */
  hired?: boolean;
  /** A bus's doors, 0 shut .. 15 open (bus.ts busDoor). */
  door?: number;
}

/**
 * A bus's props (it carries none of a car's): its advert (0 the plain livery, 1..4 one of bus.ts's)
 * in the low three bits, its route (the LEDs, traffic.ts ROUTES) in the next four.
 */
export const busProps = (ad: number, route: number): number => (ad & 7) | ((route & 15) << 3);

export const PROP = { stickers: 0, learner: 1, charm: 2, handbag: 3, shopping: 4, shelf: 5, backpack: 6, phone: 7 } as const;

export const packTraits = (t: Traits): number => (t.age & 7) | (t.green ? 8 : 0) | ((t.tint & 3) << 4) | ((t.props & 255) << 6) | (t.hired ? 1 << 14 : 0) | (((t.door ?? 0) & 15) << 15);

export const unpackTraits = (n: number): Traits => ({ age: n & 7, green: !!(n & 8), tint: (n >> 4) & 3, props: (n >> 6) & 255, hired: !!(n & (1 << 14)), door: (n >> 15) & 15 });

/** The same number with a bus's doors this far open (0..1). */
export const withDoor = (n: number, open: number): number => (n & ~(15 << 15)) | (Math.round(Math.min(1, Math.max(0, open)) * 15) << 15);

/** The same, for the shaders. */
export const TRAIT_GLSL = `
float traitAge(float t) { return mod(t, 8.0) / 7.0; }
float traitGreen(float t) { return mod(floor(t / 8.0 + 0.001), 2.0); }
float traitTint(float t) { return mod(floor(t / 16.0 + 0.001), 4.0); }
float traitProp(float t, float slot) { return mod(floor(t / exp2(6.0 + slot) + 0.001), 2.0); }
float traitHired(float t) { return mod(floor(t / 16384.0 + 0.001), 2.0); }
float traitDoor(float t) { return mod(floor(t / 32768.0 + 0.001), 16.0) / 15.0; }
float traitBusAd(float t) { return mod(floor(t / 64.0 + 0.001), 8.0); }
float traitRoute(float t) { return mod(floor(t / 512.0 + 0.001), 16.0); }
`;
