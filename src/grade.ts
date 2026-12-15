import * as THREE from 'three';
import { REAL } from './world/realLook';
import { SKY_HORIZON, SKY_TOP } from './world/night';

// How many points the ambient occlusion reads round each pixel (?aotaps= to try others). There is no blur after it, so
// the pixel-to-pixel turn of the spiral shows as a weave of dots wherever something is really shaded (a white car's
// bumper, the ground under it): with eight it was plain on white paint (ISSUES B192, 11-27).
// Light thrown back from walls and ground (ROADMAP 光影一轮 3; a trial for the user to pick, off unless ?rbounce=<strength>,
// e.g. 0.35; ?rbouncer= its reach in m).
const BOUNCE_K = REAL ? Number(new URLSearchParams(location.search).get('rbounce') ?? 0) : 0;
const BOUNCE_R = Number(new URLSearchParams(location.search).get('rbouncer') ?? 3);
// Motion blur (ROADMAP 光影一轮 7; a trial for the user to pick, off unless ?rblur=<shutter>, e.g. 0.5: the share of a
// frame's movement each streak covers).
// Motion blur: on by default in the real look (user 11-30 「只开模糊」), ?rblur=0 turns it off.
const BLUR = REAL ? Number(new URLSearchParams(location.search).get('rblur') ?? 0.5) : 0;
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
  #ifdef BOUNCE
    uniform float bounceK; uniform float bounceR;
  #endif
  #ifdef BLUR
    uniform float blurK; uniform mat4 camWorld; uniform mat4 prevViewProj; uniform mat4 boxInv; uniform vec3 boxHalf;
  #endif
  #ifdef AIR
    uniform float airK; uniform float airH; uniform float airMax; uniform vec3 airColor; uniform vec3 airSun; uniform vec3 airHorizon; uniform vec3 airTop; uniform float airFar;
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
    float hazeAt(vec2 uv, out vec3 V, out float far) {
      V = vec3(0.0, 0.0, -1.0);
      far = 0.0;
      float d = depthAt(uv);
      if (airK <= 0.0 || d > cameraFar * 0.995) return 0.0;  // (0.9 till 12-16: the far rim of the ground plane, unhazed, a grey line along the horizon.)
      vec3 P = posAt(uv, d);
      float dist = length(P);
      V = P / dist;
      float y0 = max(camY, 0.0), y1 = max(camY + dot(camRowY, P), 0.0);
      float a = exp(-y0 / airH), b = exp(-y1 / airH);
      float mean = abs(y1 - y0) > 0.5 ? airH * (a - b) / (y1 - y0) : 0.5 * (a + b);
      // (Thin close by, as clear air is: a wall 40 m off keeps its contrast, the blocks 300 m off go pale.)
      // Far out (by day) thicker, and of the sky's own colour behind the point (main.ts createSky: horizon to overhead), so
      // the far plain and towers end in the sky, not as a flat grey band under it with ghost towers in it, as when all
      // of it was the fog's colour up to airMax (12-15, ISSUES B260 待办 ⑤). The sky itself takes none.
      far = smoothstep(1500.0, 5000.0, dist) * airFar;
      return mix(min(1.0 - exp(-airK * dist * (dist / (dist + 120.0)) * mean), airMax), 0.85, far);
    }
  #endif

  void main() {
    vec2 uv = vUv * drawn;
    vec3 c = tap(uv);
    #ifdef BLUR
      // Motion blur (on in the real look, ?rblur=0 off, user 11-30; ROADMAP 光影一轮 7): only while driving fast or turning the camera fast
      // (blurK, set a frame at a time in ColourGrade.render; 0 on foot, where the picture is as without it). The point
      // seen here, put where the camera saw it a fixed shutter earlier (its smoothed motion, ColourGrade.motion), gives its streak on screen; the player's own vehicle (and
      // its rider), going along with the camera, none; a sample nearer the camera than the point is left out, so
      // the car isn't smeared over the street behind it.
      if (blurK > 0.0) {
        float db = depthAt(uv);
        vec3 Pw = (camWorld * vec4(posAt(uv, min(db, cameraFar * 0.5)), 1.0)).xyz;
        vec3 inBox = abs((boxInv * vec4(Pw, 1.0)).xyz);
        if (any(greaterThan(inBox, boxHalf))) {
          vec4 pc = prevViewProj * vec4(Pw, 1.0);
          vec2 prevUv = (pc.xy / max(pc.w, 1e-3) * 0.5 + 0.5) * drawn;
          vec2 vel = (uv - prevUv) * blurK;
          float vl = length(vel / drawn);
          if (vl > 0.0015) {
            vel *= min(1.0, 0.035 / vl);
            vec3 sum = c; float n = 1.0;
            for (int i = 1; i <= 7; i++) {
              vec2 su = uv + vel * (float(i) / 7.0 - 0.5);
              if (depthAt(su) < db * 0.85) continue;
              sum += tap(su); n += 1.0;
            }
            c = sum / n;
          }
        }
      }
    #endif
    #ifdef AIR
      vec3 airV;
      float airFarW;
      float haze = hazeAt(uv, airV, airFarW);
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
    #ifdef BOUNCE
      // Light thrown back by what stands near (?rbounce=1, ROADMAP 光影一轮 3, trial): twelve points within \`bounceR\`
      // metres, those standing towards the surface's normal (a wall across a lane, the ground at a wall's foot) give
      // their colour, clamped to white (no sign or lamp spills its glow), the sky none. It turns the pixel's own hue
      // towards theirs and lifts it a little by their brightness: a multiplier, so the black stays black and the
      // shade isn't greyed.
      if (bounceK > 0.0 && d < 250.0) {
        vec3 Pb = posAt(uv, d);
        // (The normal from whichever neighbour each way lies nearer in depth: across an edge the other one is on
        // something else, and the normal from it threw a halo of colour round every pole and sill.)
        vec2 ex = vec2(texel.x, 0.0), ey = vec2(0.0, texel.y);
        float dl = depthAt(uv - ex), dr = depthAt(uv + ex), dd = depthAt(uv - ey), du = depthAt(uv + ey);
        vec3 Tx = abs(dr - d) < abs(dl - d) ? posAt(uv + ex, dr) - Pb : Pb - posAt(uv - ex, dl);
        vec3 Ty = abs(du - d) < abs(dd - d) ? posAt(uv + ey, du) - Pb : Pb - posAt(uv - ey, dd);
        vec3 Nb = normalize(cross(Tx, Ty));
        // An edge pixel (depth jumping both ways) takes none.
        float edgeB = 1.0 - smoothstep(0.02, 0.06, min(abs(dr - d) + abs(dl - d), abs(du - d) + abs(dd - d)) / d);
        float nb = fract(52.9829189 * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
        vec2 reachB = bounceR / (d * tanHalf) * 0.5 * drawn;
        vec3 got = vec3(0.0); float wsum = 0.0;
        for (int i = 0; i < 12; i++) {
          float t = (float(i) + 0.5) / 12.0;
          float a = float(i) * 2.39996 + nb * 6.2831853;
          vec2 o = vec2(cos(a), sin(a)) * (0.25 + 0.75 * sqrt(t)) * reachB;
          float ds = depthAt(uv + o);
          if (ds > cameraFar * 0.9) continue;
          vec3 v = posAt(uv + o, ds) - Pb;
          float len = max(length(v), 1e-3);
          float w = max(0.0, dot(Nb, v) / len - 0.2) * (1.0 - smoothstep(0.0, bounceR * bounceR, dot(v, v)));
          got += min(tap(uv + o), vec3(1.0)) * w;
          wsum += w;
        }
        if (wsum > 0.0) {
          vec3 mean = got / wsum;
          float ml = max(luma(mean), 1e-3);
          float share = bounceK * edgeB * clamp(wsum / 3.0, 0.0, 1.0) * (1.0 - smoothstep(150.0, 250.0, d));
          c *= mix(vec3(1.0), mean / ml, share) * (1.0 + share * min(ml, 1.0) * 0.6);
        }
      }
    #endif
    #ifdef AIR
      // The air's own light: the haze's colour, warmer and brighter looking towards the sun.
      float toSun = max(dot(airV, sunView), 0.0);
      vec3 skyBehind = mix(airHorizon, airTop, pow(clamp(dot(camRowY, airV), 0.0, 1.0), 0.45));
      c = mix(c, mix(airColor + airSun * (0.25 * pow(toSun, 4.0) + 0.75 * pow(toSun, 24.0)), skyBehind, airFarW), haze);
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
        airK: { value: 0 }, airH: { value: 60 }, airMax: { value: 0.6 }, airColor: { value: new THREE.Color() }, airSun: { value: new THREE.Color() }, airHorizon: SKY_HORIZON, airTop: SKY_TOP, airFar: { value: 0 },
        camY: { value: 0 }, camRowY: { value: new THREE.Vector3() }, sunView: { value: new THREE.Vector3() }, realSat: { value: 0.8 },
        bounceK: { value: BOUNCE_K }, bounceR: { value: BOUNCE_R },
        blurK: { value: 0 }, camWorld: { value: new THREE.Matrix4() }, prevViewProj: { value: new THREE.Matrix4() }, boxInv: { value: new THREE.Matrix4() }, boxHalf: { value: new THREE.Vector3() },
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
    return { ...(samples === 0 ? { FXAA: '' } : {}), ...(REAL ? { AIR: '' } : {}), ...(BOUNCE_K > 0 ? { BOUNCE: '' } : {}), ...(BLUR > 0 ? { BLUR: '' } : {}), AO_TAPS: String(AO_TAPS) };
  }

  /**
   * The air (world/realLook.ts, ?real=1 only): `k` its thickness at the ground (per m, 0 = none), `height` how fast
   * it thins upwards (m), `colour` its own colour (linear), `sun` the glow towards the sun, `sunDir` towards the sun
   * (world); `sat` the picture's saturation. Set once a frame.
   */
  setAir(k: number, height: number, max: number, colour: THREE.Color, sun: THREE.Color, sunDir: THREE.Vector3, camera: THREE.Camera, sat: number, far = 1): void {
    const u = this.material.uniforms;
    u.airFar.value = k > 0 ? far : 0;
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

  /**
   * The blur's camera motion, smoothed: velocity (m/s) and turn (rad/s about a world axis). Frame times here swing
   * between ~20 and ~45 ms, so the raw step from one frame to the next swung with them and the streaks grew and
   * shrank every frame, which read as the vehicle surging back and forth (user 11-30). The blur is drawn instead
   * from where this smoothed motion puts the camera a fixed SHUTTER earlier, so its length follows the speed only.
   */
  private readonly prev = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), at: -1, vel: new THREE.Vector3(), spin: new THREE.Vector3(), k: 0 };
  private driving = false;
  private ride: THREE.Object3D | null = null;
  private readonly box = new THREE.Box3();
  /**
   * What the motion blur needs to know a frame at a time (main.ts): whether the player is driving or riding, and the
   * vehicle's object, which (with a metre and a half above it for a rider) moves with the camera and takes no blur.
   */
  setMotion(driving: boolean, ride: THREE.Object3D | null): void {
    this.driving = driving;
    this.ride = ride;
  }
  /** Starts the next frame's blur afresh (a cut: teleporting, getting in or out, the map shut). */
  resetMotion(): void { this.prev.at = -1; }

  private motion(camera: THREE.PerspectiveCamera): void {
    const u = this.material.uniforms, p = this.prev, now = performance.now() / 1000;
    const SHUTTER = 1 / 30, SMOOTH = 0.2; // s: how far back the blur looks; how long the motion is averaged over
    camera.updateMatrixWorld();
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3();
    camera.matrixWorld.decompose(pos, quat, scale);
    const dt = now - p.at;
    let target = 0;
    if (p.at >= 0 && dt > 0 && dt < 0.1) {
      const vel = pos.clone().sub(p.pos).divideScalar(dt);
      const dq = quat.clone().multiply(p.quat.clone().invert()); // world-frame turn over the frame
      if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      const angle = 2 * Math.acos(Math.min(1, dq.w)), s = Math.sqrt(Math.max(1e-12, 1 - dq.w * dq.w));
      const spin = new THREE.Vector3(dq.x / s, dq.y / s, dq.z / s).multiplyScalar(angle / dt);
      // A cut (a teleport, a camera swung round in one frame) gives none and starts the average afresh.
      if (vel.length() < 120 && spin.length() < 12) {
        const a = 1 - Math.exp(-dt / SMOOTH);
        p.vel.lerp(vel, a); p.spin.lerp(spin, a);
        const step = (lo: number, hi: number, x: number) => THREE.MathUtils.smoothstep(x, lo, hi);
        target = BLUR * Math.max(this.driving ? step(6, 16, p.vel.length()) : 0, step(2.5, 6, p.spin.length()));
      } else { p.vel.set(0, 0, 0); p.spin.set(0, 0, 0); }
      p.k += (target - p.k) * (1 - Math.exp(-dt / SMOOTH));
    } else { p.vel.set(0, 0, 0); p.spin.set(0, 0, 0); p.k = 0; }
    const k = p.k < BLUR * 0.05 ? 0 : p.k; // the tail of the ramp: below sight, keep the pass off
    u.blurK.value = k / BLUR; // the streak length is set by SHUTTER and BLUR below; blurK only fades it in and out
    // Where the smoothed motion puts the camera SHUTTER * BLUR earlier (0.5: half a 30 fps frame, the length it had before).
    const back = SHUTTER * BLUR;
    const prevPos = pos.clone().addScaledVector(p.vel, -back);
    const turn = p.spin.length() * back;
    const prevQuat = turn > 1e-6 ? new THREE.Quaternion().setFromAxisAngle(p.spin.clone().normalize(), -turn).multiply(quat) : quat.clone();
    const prevView = new THREE.Matrix4().compose(prevPos, prevQuat, scale).invert();
    (u.prevViewProj.value as THREE.Matrix4).multiplyMatrices(camera.projectionMatrix, prevView);
    (u.camWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
    const half = u.boxHalf.value as THREE.Vector3, inv = u.boxInv.value as THREE.Matrix4;
    const mesh = this.ride as THREE.Mesh | null;
    if (this.driving && mesh?.geometry) {
      mesh.geometry.computeBoundingBox();
      this.box.copy(mesh.geometry.boundingBox!);
      this.box.max.y += 1.5;
      this.box.expandByScalar(0.15);
      const centre = this.box.getCenter(new THREE.Vector3());
      this.box.getSize(half).multiplyScalar(0.5);
      mesh.updateMatrixWorld();
      inv.copy(mesh.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(centre.x, centre.y, centre.z)).invert();
    } else { half.set(-1, -1, -1); inv.identity(); }
    p.pos.copy(pos); p.quat.copy(quat); p.at = now;
  }

  /** The city and an adjoining room can supply a single resolved HDR image
   * and depth buffer. Apply exposure, AO, motion, colour and AA exactly once. */
  begin(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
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
    if (BLUR > 0) this.motion(camera);
    renderer.setRenderTarget(this.target);
  }

  present(renderer: THREE.WebGLRenderer): void {
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.begin(renderer, camera);
    renderer.render(scene, camera);
    this.present(renderer);
  }
}
