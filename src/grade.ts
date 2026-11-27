import * as THREE from 'three';
import { REAL } from './world/realLook';

// How many points the ambient occlusion reads round each pixel (?aotaps= to try others). There is no blur after it, so
// the pixel-to-pixel turn of the spiral shows as a weave of dots wherever something is really shaded (a white car's
// bumper, the ground under it): with eight it was plain on white paint (ISSUES B192, 11-27).
const AO_TAPS = Math.max(4, Math.min(32, Math.round(Number(new URLSearchParams(location.search).get('aotaps') ?? 16))));

// The picture's last pass (docs/art-style.html, step 1; ISSUES B93): the scene is drawn into an off-screen
// buffer in linear light, with its depth, and copied to the screen through one full-screen pass that
//   - darkens the creases where things meet (screen-space ambient occlusion from the depth: the ground
//     under cars and feet, the foot of walls, the inside of doorways), as Taipei Rush's post pass does;
//   - lets the brightest things glow softly (bloom: lit signs and lamps);
//   - maps the lights' brightness to the screen's (ACES filmic, the same curve as Taipei Rush), so the sun
//     can be much stronger than the sky and the picture keeps its contrast;
//   - warms it a little and takes a little saturation out (the San Andreas grade, `amount`);
//   - smooths edges when the buffer has no multisampling (FXAA, the low tier: quality.ts);
//   - darkens the corners a touch (vignette).
// `amount` blends the grade between the plain picture (0) and the full look (1).

const fragmentShader = `
  precision highp float;
  uniform sampler2D tDiffuse; uniform sampler2D tDepth;
  uniform vec2 texel; uniform vec2 drawn; uniform float amount;
  uniform float exposure; uniform float ao; uniform float aoRadius; uniform float bloom; uniform float vignette; uniform float clarity; uniform float contrast;
  uniform float cameraNear; uniform float cameraFar; uniform vec2 tanHalf; uniform vec2 size;
  #ifdef AIR
    uniform float airK; uniform float airH; uniform float airMax; uniform vec3 airColor; uniform vec3 airSun;
    uniform float camY; uniform vec3 camRowY; uniform vec3 sunView; uniform float realSat;
  #endif
  varying vec2 vUv;

  // The scene fills the corner \`drawn\` of the buffer (resolution.ts): read only from there.
  vec2 at(vec2 uv) { return clamp(uv, texel, drawn - texel); }
  vec3 tap(vec2 uv) { return texture2D(tDiffuse, at(uv)).rgb; }
  // Depth as metres in front of the camera.
  float depthAt(vec2 uv) {
    float z = texture2D(tDepth, at(uv)).x * 2.0 - 1.0;
    return 2.0 * cameraNear * cameraFar / (cameraFar + cameraNear - z * (cameraFar - cameraNear));
  }
  // The point seen at \`uv\`, in camera space (x right, y up, z towards the viewer).
  vec3 posAt(vec2 uv, float d) {
    vec2 ndc = (uv / drawn) * 2.0 - 1.0;
    return vec3(ndc * tanHalf * d, -d);
  }
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

  // ACES filmic, as three.js has it (a 1/0.6 scale for a bright room).
  vec3 aces(vec3 color) {
    const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
    const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
    color *= exposure / 0.6;
    color = inM * color;
    vec3 a = color * (color + 0.0245786) - 0.000090537;
    vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
    color = outM * (a / b);
    return clamp(color, 0.0, 1.0);
  }

  // Antialiasing without multisampling (FXAA, the short form): the neighbours' brightness picks an
  // edge direction and the colour is blended along it. On the linear buffer, judged by a compressed
  // brightness that stands in for the mapped one.
  float lumaC(vec3 c) { float l = luma(c); return l / (1.0 + l); }
  vec3 fxaa(vec2 uv, vec3 rgbM) {
    vec2 px = texel * drawn;
    vec3 rgbNW = tap(uv + vec2(-1.0, -1.0) * px), rgbNE = tap(uv + vec2(1.0, -1.0) * px);
    vec3 rgbSW = tap(uv + vec2(-1.0, 1.0) * px), rgbSE = tap(uv + vec2(1.0, 1.0) * px);
    float lNW = lumaC(rgbNW), lNE = lumaC(rgbNE), lSW = lumaC(rgbSW), lSE = lumaC(rgbSE), lM = lumaC(rgbM);
    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    if (lMax - lMin < max(0.03, lMax * 0.125)) return rgbM;
    vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
    float dirReduce = max((lNW + lNE + lSW + lSE) * (0.25 * 0.125), 1.0 / 128.0);
    float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = min(vec2(8.0), max(vec2(-8.0), dir * rcpDirMin)) * px;
    vec3 rgbA = 0.5 * (tap(uv + dir * (1.0 / 3.0 - 0.5)) + tap(uv + dir * (2.0 / 3.0 - 0.5)));
    vec3 rgbB = rgbA * 0.5 + 0.25 * (tap(uv + dir * -0.5) + tap(uv + dir * 0.5));
    float lB = lumaC(rgbB);
    return (lB < lMin || lB > lMax) ? rgbA : rgbB;
  }

  #ifdef AIR
    // The air between the eye and the point seen at \`uv\` (world/realLook.ts, ?real=1): its thickness from the
    // distance and the heights at both ends (thick near the ground, thinning upwards), 0 for the sky.
    float hazeAt(vec2 uv, out vec3 V) {
      V = vec3(0.0, 0.0, -1.0);
      float d = depthAt(uv);
      if (airK <= 0.0 || d > cameraFar * 0.9) return 0.0;
      vec3 P = posAt(uv, d);
      float dist = length(P);
      V = P / dist;
      float y0 = max(camY, 0.0), y1 = max(camY + dot(camRowY, P), 0.0);
      float a = exp(-y0 / airH), b = exp(-y1 / airH);
      float mean = abs(y1 - y0) > 0.5 ? airH * (a - b) / (y1 - y0) : 0.5 * (a + b);
      // (Thin close by, as clear air is: a wall 40 m off keeps its contrast, the blocks 300 m off go pale.)
      return min(1.0 - exp(-airK * dist * (dist / (dist + 120.0)) * mean), airMax);
    }
  #endif

  void main() {
    vec2 uv = vUv * drawn;
    vec3 c = tap(uv);
    #ifdef AIR
      vec3 airV;
      float haze = hazeAt(uv, airV);
    #endif
    #ifdef FXAA
      c = fxaa(uv, c);
    #endif
    // Clarity (ISSUES B102, after GTA5's crisp look): the pixel pushed away from the average of its four neighbours
    // a texel and a half off, so edges and fine relief stand out a little; before the occlusion, whose grain it
    // would otherwise sharpen.
    if (clarity > 0.0) {
      vec2 cp = texel * drawn * 1.5;
      vec3 around = 0.25 * (tap(uv + vec2(cp.x, 0.0)) + tap(uv - vec2(cp.x, 0.0)) + tap(uv + vec2(0.0, cp.y)) + tap(uv - vec2(0.0, cp.y)));
      c = max(c + (c - around) * clarity, 0.0);
    }

    // Ambient occlusion: eight points on a spiral round the pixel, as far out on screen as \`aoRadius\`
    // metres are at that depth; each that stands in front of the surface, towards its normal, shades it.
    float d = depthAt(uv);
    float occlusion = 1.0;
    if (ao > 0.0 && d < 600.0) {
      vec3 P = posAt(uv, d);
      // The surface's normal from the depth one buffer texel to the right and up (towards the inside at the
      // buffer's edge). Not from the screen derivatives: with the scene drawn into part of the buffer
      // (setScale) and stretched, the nearest-sampled depth repeats a row every few screen rows, where
      // dFdy was then zero and the normal nonsense, a dark line across every flat surface (ISSUES B99).
      vec2 sx = vec2(uv.x + texel.x * 1.5 < drawn.x ? texel.x : -texel.x, 0.0);
      vec2 sy = vec2(0.0, uv.y + texel.y * 1.5 < drawn.y ? texel.y : -texel.y);
      vec3 Px = (posAt(uv + sx, depthAt(uv + sx)) - P) * sign(sx.x);
      vec3 Py = (posAt(uv + sy, depthAt(uv + sy)) - P) * sign(sy.y);
      vec3 N = normalize(cross(Px, Py));
      // The spiral turned by a noise that changes pixel to pixel (interleaved gradient noise), so the
      // taps read as grain, not as rings.
      vec2 px = gl_FragCoord.xy;
      float noise = fract(52.9829189 * fract(0.06711056 * px.x + 0.00583715 * px.y));
      vec2 reach = aoRadius / (d * tanHalf) * 0.5 * drawn;
      float sum = 0.0;
      for (int i = 0; i < AO_TAPS; i++) {
        float t = (float(i) + 0.5) / float(AO_TAPS);
        float a = float(i) * 2.39996 + noise * 6.2831853;
        vec2 o = vec2(cos(a), sin(a)) * sqrt(t) * reach;
        float ds = depthAt(uv + o);
        vec3 v = posAt(uv + o, ds) - P;
        float len = max(length(v), 1e-4);
        float toward = max(0.0, dot(N, v) / len - 0.12);
        float near = 1.0 - smoothstep(0.0, aoRadius * aoRadius * 2.5, dot(v, v));
        sum += toward * near;
      }
      occlusion = clamp(1.0 - ao * sum * 1.6 / float(AO_TAPS), 0.0, 1.0);
      // Fades out towards the horizon, where the taps all land on one patch of ground.
      occlusion = mix(occlusion, 1.0, smoothstep(300.0, 600.0, d));
    }
    c *= occlusion;
    #ifdef AIR
      // The air's own light: the haze's colour, warmer and brighter looking towards the sun.
      float toSun = max(dot(airV, sunView), 0.0);
      c = mix(c, airColor + airSun * (0.25 * pow(toSun, 4.0) + 0.75 * pow(toSun, 24.0)), haze);
    #endif

    // Bloom: what is brighter than white spills a little round itself.
    vec3 glow = vec3(0.0);
    if (bloom > 0.0) {
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853982;
        vec2 o = vec2(cos(a), sin(a)) * texel * 7.0 * drawn;
        glow += max(tap(uv + o) - 0.85, 0.0) + max(tap(uv + o * 2.2) - 0.85, 0.0);
      }
      glow /= 16.0;
    }
    vec3 hdr = c + glow * bloom;

    vec3 mapped = aces(hdr);
    // The grade: a little warmer, a little less saturated.
    float l = luma(mapped);
    #ifdef AIR
      // (?real=1: as a camera has it. Less saturated, hardly tinted; the shade keeps the sky's blue.)
      vec3 g = mix(vec3(l), mapped, realSat) * vec3(1.02, 1.0, 0.975);
    #else
    vec3 g = mix(vec3(l), mapped, 0.9);
    g *= vec3(1.04, 1.0, 0.94);
    g = mix(mapped, g, amount);
    #endif
    // Contrast (ISSUES B102, after GTA5's and Taipei Rush's harder grade): the mapped picture pulled away from
    // mid-grey a little, in the display's own gamma (about linear 0.5 it crushed the night's walls to black).
    if (contrast != 1.0) {
      vec3 sg = pow(max(g, vec3(0.0)), vec3(1.0 / 2.2));
      g = pow(clamp((sg - 0.5) * contrast + 0.5, 0.0, 1.0), vec3(2.2));
    }
    // The vignette.
    vec2 q = vUv - 0.5;
    g *= 1.0 - vignette * smoothstep(0.25, 0.8, dot(q, q) * 2.0);
    gl_FragColor = vec4(g, 1.0);
    #include <colorspace_fragment>
  }`;

/** What the pass does beyond the tone mapping, by picture tier (quality.ts). */
export interface PostSettings {
  /** Ambient occlusion strength (0 = off) and reach (m). */
  ao: number;
  aoRadius: number;
  /** How much the brightest things glow (0 = off). */
  bloom: number;
  vignette: number;
  /** Local contrast: how far a pixel is pushed from its neighbours' average (0 = off). */
  clarity?: number;
  /** Contrast about mid-grey after the tone mapping (1 = as mapped). */
  contrast?: number;
}

export class ColourGrade {
  /** The scene is drawn here (with a stencil buffer: the canals cut the ground with it), its depth kept. */
  readonly target: THREE.WebGLRenderTarget;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(amount: number, samples = 4, post: PostSettings = { ao: 0.7, aoRadius: 0.8, bloom: 0.6, vignette: 0.18 }) {
    this.target = this.makeTarget(samples);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.target.texture }, tDepth: { value: this.target.depthTexture },
        texel: { value: new THREE.Vector2(1, 1) }, drawn: { value: new THREE.Vector2(1, 1) }, size: { value: new THREE.Vector2(1, 1) },
        amount: { value: amount }, exposure: { value: 1 },
        ao: { value: post.ao }, aoRadius: { value: post.aoRadius }, bloom: { value: post.bloom }, vignette: { value: post.vignette }, clarity: { value: post.clarity ?? 0 }, contrast: { value: post.contrast ?? 1 },
        cameraNear: { value: 0.3 }, cameraFar: { value: 16000 }, tanHalf: { value: new THREE.Vector2(1, 1) },
        airK: { value: 0 }, airH: { value: 60 }, airMax: { value: 0.6 }, airColor: { value: new THREE.Color() }, airSun: { value: new THREE.Color() },
        camY: { value: 0 }, camRowY: { value: new THREE.Vector3() }, sunView: { value: new THREE.Vector3() }, realSat: { value: 0.8 },
      },
      defines: this.defines(samples),
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
  }

  private makeTarget(samples: number): THREE.WebGLRenderTarget {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
    depthTexture.format = THREE.DepthStencilFormat;
    return new THREE.WebGLRenderTarget(1, 1, { samples, type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true, depthTexture });
  }

  // (AO_TAPS: see the top of the file.)
  private defines(samples: number): Record<string, string> {
    return { ...(samples === 0 ? { FXAA: '' } : {}), ...(REAL ? { AIR: '' } : {}), AO_TAPS: String(AO_TAPS) };
  }

  /**
   * The air (world/realLook.ts, ?real=1 only): `k` its thickness at the ground (per m, 0 = none), `height` how fast
   * it thins upwards (m), `colour` its own colour (linear), `sun` the glow towards the sun, `sunDir` towards the sun
   * (world); `sat` the picture's saturation. Set once a frame.
   */
  setAir(k: number, height: number, max: number, colour: THREE.Color, sun: THREE.Color, sunDir: THREE.Vector3, camera: THREE.Camera, sat: number): void {
    const u = this.material.uniforms;
    u.airK.value = k; u.airH.value = height; u.airMax.value = max; u.realSat.value = sat;
    (u.airColor.value as THREE.Color).copy(colour);
    (u.airSun.value as THREE.Color).copy(sun);
    const m = camera.matrixWorld.elements;
    u.camY.value = m[13];
    (u.camRowY.value as THREE.Vector3).set(m[1], m[5], m[9]);
    (u.sunView.value as THREE.Vector3).copy(sunDir).transformDirection(camera.matrixWorldInverse);
  }

  get amount(): number { return this.material.uniforms.amount.value as number; }
  set amount(v: number) { this.material.uniforms.amount.value = THREE.MathUtils.clamp(v, 0, 1); }

  /** The light's scale into the screen's (1 = as lit). */
  get exposure(): number { return this.material.uniforms.exposure.value as number; }
  set exposure(v: number) { this.material.uniforms.exposure.value = v; }

  /** The extra effects, by picture tier. */
  setPost(post: PostSettings): void {
    const u = this.material.uniforms;
    u.ao.value = post.ao; u.aoRadius.value = post.aoRadius; u.bloom.value = post.bloom; u.vignette.value = post.vignette; u.clarity.value = post.clarity ?? 0; u.contrast.value = post.contrast ?? 1;
  }

  /** Multisampling (0 = none; the picture tier, quality.ts): the buffer made again, the edges then smoothed in the pass. */
  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    const { width, height } = this.target;
    this.target.depthTexture?.dispose();
    this.target.dispose();
    const fresh = this.makeTarget(samples);
    (this as { target: THREE.WebGLRenderTarget }).target = fresh;
    fresh.setSize(width, height);
    this.material.uniforms.tDiffuse.value = fresh.texture;
    this.material.uniforms.tDepth.value = fresh.depthTexture;
    this.material.defines = this.defines(samples);
    this.material.needsUpdate = true;
  }

  /** In drawing-buffer pixels. */
  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    (this.material.uniforms.texel.value as THREE.Vector2).set(1 / width, 1 / height);
    (this.material.uniforms.size.value as THREE.Vector2).set(width, height);
  }

  /**
   * How much of the buffer each way the scene is drawn at (0.3..1), the rest left out and the
   * picture stretched over the screen: fewer pixels to fill without reallocating anything, so it
   * can change from one frame to the next without a hitch (resolution.ts).
   */
  setScale(k: number): void {
    this.scale = THREE.MathUtils.clamp(k, 0.3, 1);
  }

  private scale = 1;

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const w = Math.max(1, Math.round(this.target.width * this.scale)), h = Math.max(1, Math.round(this.target.height * this.scale));
    this.target.viewport.set(0, 0, w, h);
    this.target.scissor.set(0, 0, w, h);
    this.target.scissorTest = this.scale < 1;
    const u = this.material.uniforms;
    (u.drawn.value as THREE.Vector2).set(w / this.target.width, h / this.target.height);
    u.cameraNear.value = camera.near;
    u.cameraFar.value = camera.far;
    const p = camera.projectionMatrix.elements;
    (u.tanHalf.value as THREE.Vector2).set(1 / p[0], 1 / p[5]);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }
}
