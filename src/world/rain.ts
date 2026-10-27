import * as THREE from 'three';
import { NIGHT } from './night';
import type { RainCover } from './rainCover';
import { RAIN } from './weather';

// Rain falling round the camera (art-style「下雨」: 雨丝是细竖线), ISSUES B81: short thin streaks in a box
// that goes with the camera, falling and wrapping round in the vertex shader, a little slanted by the
// wind. As many shown as it rains hard; none in the dry; none under a roof, its eaves, a bridge or a
// gateway (rainCover.ts, ISSUES B82).

/** The box round the camera (m): across, up, and how many streaks at full rain. */
const SIZE = 36, HIGH = 22, COUNT = 5000;
/** Falling speed (m/s) and length of a streak (m). */
const FALL = 9, LONG = 0.75;

export class RainStreaks {
  readonly mesh: THREE.LineSegments;
  private readonly material: THREE.ShaderMaterial;

  constructor(readonly cover: RainCover | null = null) {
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
        uDay: { value: new THREE.Color('#d6dde4') }, uDark: { value: new THREE.Color('#8f9bb0') },
        uCover: { value: cover?.texture ?? null }, uCoverAt: { value: cover?.origin ?? new THREE.Vector4(0, 0, 1, 0) },
      },
      vertexShader: `uniform float uTime; uniform vec3 uEye; uniform float uRain; uniform sampler2D uCover; uniform vec4 uCoverAt;
        attribute float aSeed; attribute float aEnd; varying float vFade;
        void main() {
          vec3 p = position;
          // Fewer streaks in lighter rain: the rest folded away.
          float shown = step(aSeed, uRain);
          p.y = mod(p.y - uTime * ${FALL.toFixed(1)} * (0.9 + 0.2 * aSeed), ${HIGH.toFixed(1)}) - aEnd * ${LONG.toFixed(2)};
          // Round the camera, wrapping by the box.
          vec3 o = uEye - vec3(${(SIZE / 2).toFixed(1)}, ${(HIGH * 0.35).toFixed(1)}, ${(SIZE / 2).toFixed(1)});
          vec3 w = vec3(o.x + mod(p.x - o.x, ${SIZE.toFixed(1)}), o.y + p.y, o.z + mod(p.z - o.z, ${SIZE.toFixed(1)}));
          // Slanted by the wind, the bottom end trailing.
          w.x += aEnd * 0.12;
          vFade = shown * (1.0 - smoothstep(${(SIZE * 0.3).toFixed(1)}, ${(SIZE * 0.5).toFixed(1)}, length(w.xz - uEye.xz)));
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
          gl_FragColor = vec4(mix(uDay, uDark, uNight), 0.38 * vFade);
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
  }

  update(dt: number, eye: THREE.Vector3): void {
    this.mesh.visible = RAIN.value > 0.02;
    if (!this.mesh.visible) return;
    this.material.uniforms.uTime.value += dt;
    this.cover?.update(eye);
    (this.material.uniforms.uEye.value as THREE.Vector3).copy(eye);
  }
}
