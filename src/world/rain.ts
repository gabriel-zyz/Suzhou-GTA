import * as THREE from 'three';
import { NIGHT } from './night';
import type { RainCover } from './rainCover';
import { RAIN } from './weather';
import { FX_ON, FX_TIME, WATER_KNOB, WIND } from './waterFx';

// Rain falling round the camera (art-style「下雨」: 雨丝是细竖线), ISSUES B81: short thin streaks in a box
// that goes with the camera, falling and wrapping round in the vertex shader, a little slanted by the
// wind. As many shown as it rains hard; none in the dry; none under a roof, its eaves, a bridge or a
// gateway (rainCover.ts, ISSUES B82).

/** The box round the camera (m): across, up, and how many streaks at full rain. */
const SIZE = 36, HIGH = 22, COUNT = 5000;
/** Falling speed (m/s) and length of a streak (m). */
// (B271 ⑨: 0.5 m since 12-19, ?rstreak=0 the old 0.75: the streak stands in for a drop's blur over a frame and a bit;
// at 0.75 a near one was a fifth of the screen tall.)
const FALL = 9, LONG = FX_ON.streak ? WATER_KNOB.streakLen : 0.75;
/** Splashes on the ground round the camera at full rain, and how long one lasts (s); eave drips at most (B271 ⑩). */
const SPLASHES = 700, SPLASH_LIFE = 0.22, SPLASH_REACH = 14, DRIPS = 600;
/** The places on the ground the splashes land on, and how many of them are looked up again each frame. */
const SPOTS = 384, SPOTS_PER_FRAME = 8;

/** What the splashes and drips need of the ground: its height, and whether a point is water. */
export interface RainGround {
  heightAt(x: number, y: number, ref?: number): number;
  inWater(x: number, y: number): boolean;
}

export class RainStreaks {
  readonly mesh: THREE.LineSegments;
  private readonly material: THREE.ShaderMaterial;

  /** Splashes where the drops land and drips off the eaves (B271 ⑩; ?rsplash=0 none). */
  private readonly splash: Splashes | null;
  private readonly drips: EaveDrips | null;

  constructor(readonly cover: RainCover | null = null, ground: RainGround | null = null) {
    const pos = new Float32Array(COUNT * 6), seed = new Float32Array(COUNT * 2), end = new Float32Array(COUNT * 2);
    let a = 12345;
    const r = () => ((a = (a * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < COUNT; i++) {
      const x = r() * SIZE, y = r() * HIGH, z = r() * SIZE, k = r();
      // The top and the bottom of a streak, both at the top's height: the shader moves the bottom down
      // after wrapping, so a streak never wraps one end without the other.
      pos.set([x, y, z, x, y, z], i * 6);
      seed.set([k, k], i * 2);
      end.set([0, 1], i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uEye: { value: new THREE.Vector3() }, uRain: RAIN, uNight: NIGHT,
        uDay: { value: new THREE.Color(FX_ON.streak ? '#c2c9d1' : '#d6dde4') }, uDark: { value: new THREE.Color('#8f9bb0') },
        uWind: WIND.uniform, uWindDrift: { value: new THREE.Vector2() },
        uCover: { value: cover?.texture ?? null }, uCoverAt: { value: cover?.origin ?? new THREE.Vector4(0, 0, 1, 0) },
      },
      vertexShader: `uniform float uTime; uniform vec3 uEye; uniform float uRain; uniform sampler2D uCover; uniform vec4 uCoverAt; uniform vec4 uWind; uniform vec2 uWindDrift;
        attribute float aSeed; attribute float aEnd; varying float vFade;
        void main() {
          vec3 p = position;
          // Fewer streaks in lighter rain: the rest folded away.
          float shown = step(aSeed, uRain);
          p.y = mod(p.y - uTime * ${FALL.toFixed(1)} * (0.9 + 0.2 * aSeed), ${HIGH.toFixed(1)}) - aEnd * ${LONG.toFixed(2)};
          // Round the camera, wrapping by the box.
          vec3 o = uEye - vec3(${(SIZE / 2).toFixed(1)}, ${(HIGH * 0.35).toFixed(1)}, ${(SIZE / 2).toFixed(1)});
          ${FX_ON.streak ? `// (B271 ⑨: carried by the wind, a drop moving across at the wind's speed as it falls; the streak along its path.)
          vec2 wv = vec2(uWind.x, -uWind.y);
          p.xz += uWindDrift;
          vec3 w = vec3(o.x + mod(p.x - o.x, ${SIZE.toFixed(1)}), o.y + p.y, o.z + mod(p.z - o.z, ${SIZE.toFixed(1)}));
          w.xz += wv * uWind.z / ${FALL.toFixed(1)} * aEnd * ${LONG.toFixed(2)};` : `vec3 w = vec3(o.x + mod(p.x - o.x, ${SIZE.toFixed(1)}), o.y + p.y, o.z + mod(p.z - o.z, ${SIZE.toFixed(1)}));
          // Slanted by the wind, the bottom end trailing.
          w.x += aEnd * 0.12;`}
          vFade = shown * (1.0 - smoothstep(${(SIZE * 0.3).toFixed(1)}, ${(SIZE * 0.5).toFixed(1)}, length(w.xz - uEye.xz)));
          ${FX_ON.streak ? `// (Fading out within a few metres of the eye: there a drop is too quick and too out of focus to draw a line.)
          vFade *= smoothstep(1.5, 5.0, length(w - uEye));` : ''}
          // Under cover: the streak's top below the roof, eaves or deck over it (both ends alike).
          if (uCoverAt.w > 0.5) {
            vec2 cuv = (vec2(w.x, -w.z) - uCoverAt.xy) / (uCoverAt.z * uCoverAt.w);
            if (all(greaterThan(cuv, vec2(0.0))) && all(lessThan(cuv, vec2(1.0))) && w.y + aEnd * ${LONG.toFixed(2)} < texture2D(uCover, cuv).r) vFade = 0.0;
          }
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `uniform vec3 uDay; uniform vec3 uDark; uniform float uNight; varying float vFade;
        void main() {
          if (vFade < 0.01) discard;
          gl_FragColor = vec4(mix(uDay, uDark, uNight), ${(FX_ON.streak ? WATER_KNOB.streakA : 0.38).toFixed(3)} * vFade);
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.LineSegments(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'rain';
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
    this.splash = FX_ON.splash && ground ? new Splashes(ground, cover) : null;
    this.drips = FX_ON.splash && ground && cover ? new EaveDrips(ground, cover) : null;
    if (this.splash) this.mesh.add(this.splash.mesh);
    if (this.drips) this.mesh.add(this.drips.mesh);
  }

  update(dt: number, eye: THREE.Vector3): void {
    this.mesh.visible = RAIN.value > 0.02;
    if (!this.mesh.visible) return;
    this.material.uniforms.uTime.value += dt;
    this.cover?.update(eye);
    (this.material.uniforms.uEye.value as THREE.Vector3).copy(eye);
    // (The wind's push in scene x, z, wrapped by whole boxes: the streaks wrap by the box anyway, so nothing jumps.)
    (this.material.uniforms.uWindDrift.value as THREE.Vector2).set(WIND.drift.x - Math.floor(WIND.drift.x / SIZE) * SIZE, -WIND.drift.y - Math.floor(-WIND.drift.y / SIZE) * SIZE);
    this.splash?.update(dt, eye);
    this.drips?.update(eye);
  }

  /** The canvas's height in pixels (the splashes' size on screen). */
  viewHeight(px: number): void { this.splash?.setScale(px / 2); }
}

/**
 * Where the drops land (B271 ⑩): a small crown of spray thrown up off the paving and the puddles, there and gone in a
 * fifth of a second, a few hundred at a time within SPLASH_REACH of the eye; not under cover, not on the water (the
 * canals have their rings). Each is renewed in a fresh place when it is over, on the ground's height there.
 */
class Splashes {
  readonly mesh: THREE.Points;
  private readonly pos: Float32Array;
  private readonly born: Float32Array;
  private readonly attrPos: THREE.BufferAttribute;
  private readonly attrBorn: THREE.BufferAttribute;
  private seed = 987654;
  private readonly uniforms: { uNow: { value: number }; uRain: { value: number }; uNight: { value: number }; uScale: { value: number } };

  constructor(private readonly ground: RainGround, private readonly cover: RainCover | null) {
    this.pos = new Float32Array(SPLASHES * 3);
    this.born = new Float32Array(SPLASHES).map(() => -10);
    const g = new THREE.BufferGeometry();
    this.attrPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.attrBorn = new THREE.BufferAttribute(this.born, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.attrPos);
    g.setAttribute('aBorn', this.attrBorn);
    this.uniforms = { uNow: FX_TIME, uRain: RAIN, uNight: NIGHT, uScale: { value: 800 } };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `uniform float uNow; uniform float uScale; attribute float aBorn; varying float vAge; varying float vFar; varying float vSmall;
        void main() {
          vAge = (uNow - aBorn) / ${SPLASH_LIFE.toFixed(2)};
          vec4 mv = modelViewMatrix * vec4(position + vec3(0.0, 0.02 + 0.05 * clamp(vAge, 0.0, 1.0), 0.0), 1.0);
          vFar = -mv.z;
          gl_Position = projectionMatrix * mv;
          // (A spray 3 cm across opening to 8 cm, in pixels at its distance. B271 复修: 2 cm opening to 6 cm, and one
          // smaller than two pixels drawn at two and faded by as much as it is smaller, not blown up to a pixel or two at
          // full strength: far off they were an even scatter of white dots, hail on the ground in a still.)
          float px = uScale * projectionMatrix[1][1] * (0.02 + 0.04 * vAge) / max(vFar, 0.5);
          vSmall = clamp(px / 2.0, 0.0, 1.0);
          vSmall *= vSmall;
          gl_PointSize = (vAge < 0.0 || vAge > 1.0) ? 0.0 : clamp(px, 2.0, 20.0);
        }`,
      fragmentShader: `uniform float uRain; uniform float uNight; varying float vAge; varying float vFar; varying float vSmall;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          q.y *= 1.6;
          float r = length(q);
          // A soft fleck of spray, flattened, its middle clearing as it opens; gone in a fifth of a second.
          float fleck = (1.0 - smoothstep(0.35, 1.0, r)) * (1.0 - 0.6 * vAge * (1.0 - smoothstep(0.0, 0.5, r)));
          float a = fleck * (1.0 - vAge) * (1.0 - vAge) * uRain * (1.0 - smoothstep(6.0, ${SPLASH_REACH.toFixed(1)}, vFar)) * vSmall * 0.18;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(vec3(0.78, 0.81, 0.85), vec3(0.45, 0.49, 0.56), uNight), a);
        }`,
      transparent: true, depthWrite: false, fog: false,
    });
    this.mesh = new THREE.Points(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'rain-splash';
  }

  private rnd(): number { return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647; }

  /**
   * Places on the open ground round the eye (map x, y, height; NaN height where a drop can't land), a few looked up
   * afresh each frame: the ground's height and the cover asked of SPOTS_PER_FRAME places, not of every splash (with
   * each splash looking for its own, the splashes cost a millisecond of the main thread, B271 timing).
   */
  private readonly spots = new Float32Array(SPOTS * 3).fill(NaN);
  private spotAt = 0;

  update(dt: number, eye: THREE.Vector3): void {
    void dt;
    const now = FX_TIME.value, ex = eye.x, ey = -eye.z;
    for (let k = 0; k < SPOTS_PER_FRAME; k++) {
      // Anywhere within reach, more of them near (as many per square metre at every distance).
      const a = this.rnd() * Math.PI * 2, r = Math.sqrt(this.rnd()) * SPLASH_REACH;
      const x = ex + Math.cos(a) * r, y = ey + Math.sin(a) * r;
      const h = this.ground.heightAt(x, y, eye.y - 1.7);
      const open = !(this.cover && this.cover.heightAt(x, y) > h + 0.3) && !this.ground.inWater(x, y);
      const at = this.spotAt * 3;
      this.spots[at] = x; this.spots[at + 1] = y; this.spots[at + 2] = open ? h : NaN;
      this.spotAt = (this.spotAt + 1) % SPOTS;
    }
    // (How many are alive goes with how hard it rains.)
    const live = Math.floor(SPLASHES * RAIN.value);
    let changed = false;
    for (let i = 0; i < SPLASHES; i++) {
      if (now - this.born[i] < SPLASH_LIFE * (1 + (i % 7) * 0.15)) continue;
      changed = true;
      const s = Math.floor(this.rnd() * SPOTS) * 3, h = this.spots[s + 2];
      const x = this.spots[s] + (this.rnd() - 0.5) * 0.8, y = this.spots[s + 1] + (this.rnd() - 0.5) * 0.8;
      if (i >= live || Number.isNaN(h) || Math.abs(x - ex) > SPLASH_REACH || Math.abs(y - ey) > SPLASH_REACH) {
        this.born[i] = i >= live ? -10 : now - SPLASH_LIFE * this.rnd();
        this.pos[i * 3 + 1] = -1e4;
        continue;
      }
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = h; this.pos[i * 3 + 2] = -y;
      this.born[i] = now - this.rnd() * 0.05;
    }
    if (changed) { this.attrPos.needsUpdate = true; this.attrBorn.needsUpdate = true; }
  }

  /** Half the canvas's height in pixels, for the crowns' size. */
  setScale(px: number): void { this.uniforms.uScale.value = px; }
}

/**
 * Drips off the eaves (B271 ⑩): along the eaves round the camera (rainCover.ts: the open cells next to a roof's
 * reach), drops let go from the eave's height and fall under gravity to the ground, each eave cell a drop every
 * second or so; a line along each drop's path over the frame, as the streaks are. Only off low roofs (up to
 * DRIP_TOP), the old houses' tiles, where the eaves come out over the street.
 */
const DRIP_TOP = 9;
class EaveDrips {
  readonly mesh: THREE.LineSegments;
  private readonly at: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  private version = -1;

  constructor(private readonly ground: RainGround, private readonly cover: RainCover) {
    const pos = new Float32Array(DRIPS * 6), end = new Float32Array(DRIPS * 2), seed = new Float32Array(DRIPS * 2);
    this.at = new Float32Array(DRIPS * 2 * 4);
    for (let i = 0; i < DRIPS; i++) { end.set([0, 1], i * 2); const k = Math.random(); seed.set([k, k], i * 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.attr = new THREE.BufferAttribute(this.at, 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aDrip', this.attr);
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uNow: FX_TIME, uRain: RAIN, uNight: NIGHT, uEye: { value: new THREE.Vector3() } },
      vertexShader: `uniform float uNow; uniform float uRain; attribute vec4 aDrip; attribute float aEnd; attribute float aSeed; varying float vA;
        void main() {
          // aDrip: x, ground height, -y (the scene's), eave height above the ground (0: none).
          float H = aDrip.w;
          float T = sqrt(2.0 * H / 9.8);
          float period = 0.7 + 0.9 * aSeed;
          float t = mod(uNow + aSeed * 7.3, period);
          // (Falling from rest: y = H − g t²/2; the line along the last 1/25 s of its path; between drops none.)
          float t0 = max(t - 0.04, 0.0);
          float tt = aEnd > 0.5 ? t0 : t;
          float y = H - 4.9 * tt * tt;
          vA = (H > 0.1 && t < T) ? uRain * 0.5 : 0.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(aDrip.x, aDrip.y + max(y, 0.0), aDrip.z, 1.0);
        }`,
      fragmentShader: `uniform float uNight; varying float vA;
        void main() { if (vA < 0.01) discard; gl_FragColor = vec4(mix(vec3(0.72, 0.76, 0.8), vec3(0.5, 0.55, 0.62), uNight), vA); }`,
      transparent: true, depthWrite: false, fog: false,
    });
    this.mesh = new THREE.LineSegments(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'rain-drips';
  }

  update(eye: THREE.Vector3): void {
    if (this.cover.version === this.version) return;
    this.version = this.cover.version;
    const spots = this.cover.eaveEdges();
    // (Every other eave cell along an eave at most, nearest the eye first, up to DRIPS.)
    const ex = eye.x, ey = -eye.z;
    const order: number[] = [];
    for (let k = 0; k < spots.length; k += 3) if (spots[k + 2] <= DRIP_TOP) order.push(k);
    order.sort((a, b) => Math.hypot(spots[a] - ex, spots[a + 1] - ey) - Math.hypot(spots[b] - ex, spots[b + 1] - ey));
    this.at.fill(0);
    for (let i = 0; i < Math.min(DRIPS, order.length); i++) {
      const k = order[i], x = spots[k], y = spots[k + 1];
      const g = this.ground.heightAt(x, y, eye.y - 1.7);
      const H = spots[k + 2] - g;
      if (H < 1.5 || this.ground.inWater(x, y)) continue;
      for (const e of [0, 1]) this.at.set([x, g, -y, H], (i * 2 + e) * 4);
    }
    this.attr.needsUpdate = true;
  }
}
