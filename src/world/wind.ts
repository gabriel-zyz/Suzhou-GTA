import * as THREE from 'three';
import { WIND as AIR } from './waterFx';

// The town's wind (ISSUES B273): one field of gusts for everything the wind moves — the crowns and the willows'
// hanging shoots (realTrees.ts, props.ts), their shadows, the washing on the poles (buildings.ts), the lanterns and
// pennants, the falling leaves (leafSpray.ts) and the steam off the shops' steamers. A steady breeze from one
// quarter that veers slowly, stronger in the rain, with gusts some thirty metres across travelling downwind at five
// metres a second: a tree leans when a gust reaches it and rings back at its own period after it has passed, so
// two trees a street apart never move as one and nothing swings like a metronome.
//
// `?rwind=0`: the old sway (each crown its own two sines, in object space, the shadows still). `?rwind=1.6`: the
// whole of it stronger (any number: a multiplier). `?rwindt=0`: the wind stands still with the clock under
// ?timestop (by default it blows on, so a clip under a stopped clock shows it and the sun's shadows don't creep).

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const raw = params.get('rwind');
/** The new wind (1) or the old sway (0); any other number scales the new one. */
export const WIND_ON = raw === null ? 1 : Number(raw) || 0;

/** Shader uniforms (three space: x, height, -map y). */
export const GUSTS = {
  /** 0: the old sway; else how strong the new one is drawn (a multiplier). Can be changed while running (?t=js: timing). */
  on: { value: WIND_ON },
  /** Seconds of wind (its own clock: real seconds while the game runs). */
  time: { value: 0 },
  /** Metres the gusts have travelled downwind, wrapped (the noise's lattice repeats every WRAP metres). */
  travel: { value: 0 },
  /** Where the wind blows to, in three's xz (unit): waterFx's WIND.dir (map x, y) as (x, -y). */
  dir: { value: new THREE.Vector2(0.8, -0.6) },
  /** The breeze's strength over the town (waterFx's wind speed / 3.2: about 0.45 a still day … 1.6 a wet gust). */
  base: { value: 0.6 },
  /** The camera (the shadow pass's own camera is the sun's: the near-only fades need the viewer's). */
  eye: { value: new THREE.Vector3() },
};

/** The gusts' noise lattice: cells of 32 m and 8 m, 256 of each before it repeats, so the travel wraps seamlessly. */
const WRAP = 32 * 256;
/** How fast the gusts travel downwind (m/s). */
const GUST_SPEED = 5;

/** The field in GLSL: `windGust(xz, travel)` 0 … about 1.6 times uWindBase. */
export const WIND_GLSL = /* glsl */ `
uniform float uWindOn;
uniform float uWindT;
uniform float uWindTravel;
uniform vec2 uWindDir;
uniform float uWindBase;
uniform vec3 uWindEye;
float windHash( vec2 p ) {
  p = mod( p, 256.0 );
  vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.x + p3.y ) * p3.z );
}
float windNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( windHash( i ), windHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( windHash( i + vec2( 0.0, 1.0 ) ), windHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
}
// How hard the wind blows at xz (three space), the gusts having come \`travel\` metres downwind.
float windGust( vec2 xz, float travel ) {
  vec2 q = vec2( dot( xz, uWindDir ) - travel, dot( xz, vec2( - uWindDir.y, uWindDir.x ) ) );
  float n = windNoise( q / 32.0 ) * 0.68 + windNoise( q / 8.0 + 17.0 ) * 0.32;
  return uWindBase * ( 0.3 + 1.35 * n * n );
}
`;

export const windUniforms = (): Record<string, { value: unknown }> => ({
  uWindOn: GUSTS.on, uWindT: GUSTS.time, uWindTravel: GUSTS.travel, uWindDir: GUSTS.dir, uWindBase: GUSTS.base, uWindEye: GUSTS.eye,
});

/**
 * A crown's sway (GLSL, inside a vertex shader after WIND_GLSL): the world-space offset of a point `p` (object space,
 * metres up from the tree's foot) of the tree standing at `foot` (three space), `hang` metres below where it hangs
 * from (a willow's shoot; 0 elsewhere), `seed` its own phase. Distance-faded to nothing by `fadeTo` metres from the
 * eye (the stand-ins beyond 70 m do not move; the shadow pass fades sooner).
 *   - The crown leans downwind with the gust of 0.8 s ago (its mass: it answers late and smoothly), as far as 0.25 m
 *     at seven metres up in a strong gust, more towards the top (the square of the height);
 *   - and rings at its own period (0.3 Hz, a little across the wind too), harder while a gust is on it;
 *   - a shoot swings as a pendulum from its hold, the lower the further and the later (the gust of up to two seconds
 *     ago at its tip), rising a little as it swings out (it is a fixed length);
 *   - every leaf card flutters on its own, faster.
 */
export const WIND_SWAY = (fadeTo: number) => /* glsl */ `
vec3 windSway( vec3 foot, vec3 p, float hang, float seed ) {
  float near = 1.0 - smoothstep( ${(fadeTo * 0.72).toFixed(1)}, ${fadeTo.toFixed(1)}, distance( foot, uWindEye ) );
  if ( near <= 0.0 ) return vec3( 0.0 );
  float phase = foot.x * 0.37 + foot.z * 0.23;
  float gLate = windGust( foot.xz, uWindTravel - ${(0.8 * GUST_SPEED).toFixed(2)} );
  float gNow = windGust( foot.xz, uWindTravel );
  vec2 across = vec2( - uWindDir.y, uWindDir.x );
  float up = clamp( p.y / 7.0, 0.0, 1.3 );
  float bend = up * up;
  float ring = ( 0.3 + gNow ) * sin( uWindT * 1.9 + phase ) + 0.35 * ( 0.3 + gLate ) * sin( uWindT * 3.1 + phase * 2.3 );
  vec2 d = uWindDir * ( gLate * 0.16 + ring * 0.055 ) * bend + across * ( 0.2 + gNow ) * 0.035 * sin( uWindT * 1.45 + phase * 1.7 + 1.3 ) * bend;
  float lift = 0.0;
  if ( hang > 0.01 ) {
    float gOld = windGust( foot.xz, uWindTravel - ${(2.0 * GUST_SPEED).toFixed(2)} );
    float lag = clamp( hang / 2.4, 0.0, 1.0 );
    float gl = mix( gLate, gOld, lag );
    float s2 = hang * hang;
    vec2 sw = uWindDir * s2 * ( gl * 0.11 + ( 0.25 + gl ) * 0.075 * sin( uWindT * 2.2 - hang * 1.3 + seed ) )
      + across * s2 * ( 0.2 + gl ) * 0.045 * sin( uWindT * 1.6 - hang * 1.0 + seed * 1.3 + 0.7 );
    d += sw;
    lift = 0.5 * dot( sw, sw ) / max( hang, 0.3 );
  }
  float flutter = ( 0.3 + gNow ) * 0.014 * sin( uWindT * 6.3 + p.x * 2.0 + p.z * 1.5 + phase + seed ) * min( up, 1.0 );
  return vec3( d.x, flutter + lift, d.y ) * near * uWindOn;
}
`;

// ----- the same field in script (particles, steam, falling leaves) -----

const hash = (x: number, y: number): number => {
  x = ((x % 256) + 256) % 256;
  y = ((y % 256) + 256) % 256;
  let a = (x * 0.1031) % 1, b = (y * 0.1031) % 1, c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  const r = (a + b) * c;
  return r - Math.floor(r);
};
const noise = (x: number, y: number): number => {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), e = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + e) * ux * uy;
};

/** How hard the wind blows at map (x, y) now (0 … about 1.6 × base), the gusts `ago` seconds back. */
export function gustAt(x: number, y: number, ago = 0): number {
  const tx = x, tz = -y, dx = GUSTS.dir.value.x, dz = GUSTS.dir.value.y;
  const qx = tx * dx + tz * dz - (GUSTS.travel.value - ago * GUST_SPEED), qy = -tx * dz + tz * dx;
  const n = noise(qx / 32, qy / 32) * 0.68 + noise(qx / 8 + 17, qy / 8 + 17) * 0.32;
  return GUSTS.base.value * (0.3 + 1.35 * n * n);
}

/** The wind's velocity at map (x, y) now, in map metres a second (x, y): the breeze and its gust, downwind. */
export function windAt(x: number, y: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const g = gustAt(x, y) * 3.2;
  out.x = GUSTS.dir.value.x * g;
  out.y = -GUSTS.dir.value.y * g;
  return out;
}

/**
 * On by `dt` real seconds, round the camera at `eye` (`stopped`: the clock held under ?timestop; with ?rwindt=0 the
 * wind is held with it). The breeze's quarter and strength are waterFx.ts's (B271: the rain's slant and the ripples
 * on the canals), so the trees lean the way the rain blows; the gusts are this field's.
 */
/** Seconds of real time, for things that go on with the clock stopped (a television's flicker, B273). */
export const REAL_T = { value: 0 };
/** The televisions' flicker on (1) or off (0) while running, for timing one against the other (B273). */
export const TV_ON = { value: 1 };

export function updateGusts(dt: number, eye: THREE.Vector3, stopped = false): void {
  GUSTS.eye.value.copy(eye);
  REAL_T.value = (REAL_T.value + dt) % 3600;
  if (stopped && params.get('rwindt') === '0') return;
  GUSTS.time.value += dt;
  GUSTS.travel.value = (GUSTS.travel.value + dt * GUST_SPEED) % WRAP;
  GUSTS.dir.value.set(AIR.dir.x, -AIR.dir.y);
  // (waterFx's speed 1.4 m/s still … about 5 in a wet gust: 0.45 … 1.6.)
  GUSTS.base.value = AIR.speed / 3.2;
}

/**
 * Washing on a pole (GLSL, after WIND_GLSL): the world-space offset of a point of a garment at `wp` (three space),
 * `drop` metres below the pole, the cloth's face turned `n` (xz, out from the wall), `seed` the rack's own phase. A
 * hung cloth is a pendulum about its pole: it is blown out of its plane by the wind's share across it, the further the
 * lower and the later (the gust of up to two seconds ago at the hem), flaps at its own period, and goes little way
 * towards the wall behind it (the wall's lee); swinging out it rises (it is a fixed length); a quiver along its hem.
 */
export const WASHING_SWAY_GLSL = /* glsl */ `
vec3 washingSway( vec3 wp, vec2 n, float drop, float seed ) {
  float near = 1.0 - smoothstep( 40.0, 55.0, distance( wp, uWindEye ) );
  if ( near <= 0.0 || uWindOn <= 0.0 ) return vec3( 0.0 );
  n = normalize( n + vec2( 1e-4 ) );
  float gL = windGust( wp.xz, uWindTravel - ${(1.0 * GUST_SPEED).toFixed(2)} - drop * ${(1.5 * GUST_SPEED).toFixed(2)} );
  float gN = windGust( wp.xz, uWindTravel );
  float push = dot( uWindDir, n );
  float ang = gL * 0.45 * push + ( 0.2 + gN ) * 0.2 * sin( uWindT * 3.1 + seed - drop * 2.2 ) + ( 0.15 + gN ) * 0.045 * sin( uWindT * 7.7 + seed * 2.0 + wp.x * 3.1 + wp.z * 2.3 );
  float outward = drop * ang;
  outward = outward < 0.0 ? outward * 0.35 : outward;
  vec2 along = vec2( - n.y, n.x );
  float side = drop * ( 0.15 + gN ) * 0.05 * sin( uWindT * 2.05 + seed * 1.7 );
  vec2 d = n * outward + along * side;
  return vec3( d.x, 0.5 * outward * outward / max( drop, 0.2 ), d.y ) * near * uWindOn;
}
`;
