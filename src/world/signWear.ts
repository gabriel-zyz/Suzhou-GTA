import * as THREE from 'three';
import { KNOB, REAL } from './realLook';

// 店招降饱和和做旧（用户 11-27：「招牌太新，不真实，饱和度不要太高，路上颜色太杂」）。只在拟真画面下做
// （?real=0 是原来的颜色），?rsign=0 关，别的数是强度（默认 1）。
//
// 量出来的目标（百度全景 观前街、人民路、临顿路、十全街 各 3–4 处两侧，52 块横招牌，Lab 的 C*）：真招牌 C* 的
// 中位数 7、P90 30、C* > 40 的占 4%；游戏改前同样量法（10 个机位 95 块）中位数 7、P90 49、C* > 40 的占 22%。
// 白牌黑牌两边一样多，差在有颜色的那几成太艳。所以只压艳的：越艳压得越多，白、黑、灰不动。
//
// 三样东西用同一套数：
//   1. 招牌（signs.ts）：着色器里按每块板自己的新旧程度压饱和度，再加晒褪色、积灰、上沿暗边、雨水流痕、
//      下沿积垢、细颗粒。远处平色、近处贴图、常驻大名三条路走同一段代码、吃同一组顶点数据（板上的米数、
//      新旧、朝向），走近不变色。夜里灯箱的发光按 uNight 混回接近原色，不发灰。
//   2. 别的材质上的店招色（雨棚、连锁店门头条、门面墙、落地灯箱，signTone / signToneHex）：只压饱和度。
//   3. 雨夜地上的招牌倒影（signs.ts signGlows）：压一半。

/** 强度：0 是不做（?real=0 或 ?rsign=0）。 */
export const SIGN_WEAR = REAL ? Math.max(0, KNOB.sign) : 0;

/**
 * 压饱和度：新板压这么多，最旧的板再多压 PULL_AGE（新旧差得开，街上的牌子才不是一个样）；只压 S 在 S0–S1 以上的
 * 颜色。又亮又艳的（正红、亮黄、亮粉，V0–V1 是最大最小通道之差）多压，深色的（酒红、藏青、墨绿）少压：它们的
 * 色度本来就低，压了只会发灰。压完按 DIM 压暗一点，往深里走，不往粉里走。
 */
const PULL = 0.08, PULL_AGE = 0.48, S0 = 0.2, S1 = 0.8, V0 = 0.25, V1 = 0.9, VIV_LO = 0.7, VIV_HI = 1.45, DIM = 0.25;
/** 夜里发光只压这么大一份。 */
const NIGHT_SHARE = 0.4;
/** 白天近处招牌原有的那点自发光（signs.ts 的 0.28）留多少：亮着的新灯箱在背阴里发亮，是「太新」的一半原因。 */
const DAY_GLOW = 0.55;

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 一种店招色（线性空间）压掉饱和度；`age` 0 新 – 1 旧，`share` 只压这么大一份。原地改，返回同一个对象。 */
export function signTone(c: THREE.Color, age = 0.45, share = 1): THREE.Color {
  if (SIGN_WEAR <= 0) return c;
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
  const vivid = VIV_LO + (VIV_HI - VIV_LO) * smooth(V0, V1, mx - mn);
  const p = Math.min(0.55, SIGN_WEAR * share * (PULL + PULL_AGE * age) * vivid * smooth(S0, S1, (mx - mn) / Math.max(mx, 1e-3)));
  const k = 1 - DIM * p;
  return c.setRGB((c.r + (l - c.r) * p) * k, (c.g + (l - c.g) * p) * k, (c.b + (l - c.b) * p) * k);
}

const scratch = new THREE.Color();
/** 同上，给 0xrrggbb 的颜色（shopfronts.ts 的门面色）。 */
export function signToneHex(hex: number, age = 0.45): number {
  return SIGN_WEAR <= 0 ? hex : signTone(scratch.setHex(hex), age).getHex();
}

/**
 * 一块板的新旧（0 新 – 1 旧）和一个随机数，按它在哪儿摇（8 m 一格，加店名：转角店两面的板同一个数），不按序号
 * （ISSUES B134）。一半中等（0.25–0.65），两成多是新的（0–0.15），近三成很旧（0.7–1）。
 */
export function signAge(x: number, y: number, text: number): [age: number, seed: number] {
  let h = Math.imul(Math.round(x / 8) | 0, 73856093) ^ Math.imul(Math.round(y / 8) | 0, 19349663) ^ Math.imul(text | 0, 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  const a = (h >>> 0) / 4294967296, seed = ((Math.imul(h, 0x9e3779b1) >>> 0) % 4096) / 4096;
  const age = a < 0.22 ? (a / 0.22) * 0.15 : a < 0.72 ? 0.25 + ((a - 0.22) / 0.5) * 0.4 : 0.7 + ((a - 0.72) / 0.28) * 0.3;
  return [age, seed];
}

/** 朝南的板晒得多：正南 1，东西 0.35，正北 0（ny 是板朝外的法线的北向分量）。 */
export const signSun = (ny: number): number => Math.pow(Math.min(1, Math.max(0, 0.5 - 0.5 * ny)), 1.5);

/**
 * 招牌材质的着色器补丁（signs.ts litAtNight 里调）。顶点带 aSignUv（沿板的米数、离上沿的米数、板高、板长）和
 * aSignAge（新旧，负数是这块板不做；朝南程度，加 2 是木板漆板、少压颜色；随机数；1 是立在板前的字那一层）。
 * 返回放在 `#include <emissivemap_fragment>` 之后的那段：改 diffuseColor 和 totalEmissiveRadiance（进来时 far 的
 * 自发光是 0，near 的是 0.28 × 贴图）。
 *
 * 每块板自己的东西都从它的随机数来（sR 四个数）：拼缝的间距和有没有缝、流痕的疏密长短和
 * 有没有、灰偏暖还是偏冷，相邻两块不一样。一块板之内：每张面板深浅略不同，拼缝一条细暗线；褪色是成片的、
 * 有边的、最多褪到原来色度的一半；灰积在下沿、下面两个角和几块斑上，中间是干净的；立在板前的字只沾一点脏，不跟着底一起褪。
 */
export function signWearShader(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, far: boolean): string {
  shader.uniforms.uSign = { value: SIGN_WEAR };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aSignUv;\nattribute vec4 aSignAge;\nvarying vec4 vSignUv;\nvarying vec4 vSignAge;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSignUv = aSignUv;\nvSignAge = aSignAge;');
  const f = (v: number) => v.toFixed(3);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
    uniform float uSign;
    varying vec4 vSignUv;
    varying vec4 vSignAge;
    float signHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
    float signNoise( vec2 p ) {
      vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
      return mix( mix( signHash( i ), signHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( signHash( i + vec2( 0.0, 1.0 ) ), signHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
    }
    vec3 signTone( vec3 c, float age, float share ) {
      float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      float mx = max( c.r, max( c.g, c.b ) ), mn = min( c.r, min( c.g, c.b ) );
      float vivid = mix( ${f(VIV_LO)}, ${f(VIV_HI)}, smoothstep( ${f(V0)}, ${f(V1)}, mx - mn ) );
      float p = min( 0.55, uSign * share * ( ${f(PULL)} + ${f(PULL_AGE)} * age ) * vivid * smoothstep( ${f(S0)}, ${f(S1)}, ( mx - mn ) / max( mx, 1e-3 ) ) );
      return mix( c, vec3( l ), p ) * ( 1.0 - ${f(DIM)} * p );
    }`);
  return `
    {
      // (Age below 0: a board left as it is. Sun + 2: timber or lacquer, which keeps most of its colour.)
      float sOn = step( 0.0, vSignAge.x ), sNat = step( 1.5, vSignAge.y ), sLet = vSignAge.w;
      float sAge = max( vSignAge.x, 0.0 ), sSun = vSignAge.y - 2.0 * sNat, sSeed = vSignAge.z;
      float sKeep = 1.0 - 0.7 * sNat;
      vec3 sWas = diffuseColor.rgb;
      vec2 sQ = vSignUv.xy;
      float sH = max( vSignUv.z, 0.05 ), sW = max( vSignUv.w, 0.05 );
      // Four numbers of this board's own.
      vec4 sR = fract( sSeed * vec4( 13.71, 71.31, 157.3, 311.9 ) + vec4( 0.11, 0.37, 0.59, 0.83 ) );
      // (How many metres a pixel covers: the fine marks give way to their mean where a board is a few pixels across.)
      float sFine = 1.0 - smoothstep( 0.02, 0.09, max( fwidth( sQ.x ), fwidth( sQ.y ) ) );
      vec3 sGlow = ${far ? 'diffuseColor.rgb * 0.28' : 'totalEmissiveRadiance'};
      // The sheets a board is made of (aluminium panels, printed film in widths): on over half the boards a seam
      // between them shows, each sheet a shade of its own.
      float sPanW = mix( 1.1, 2.4, sR.x ), sPanX = sQ.x / sPanW + sR.y;
      float sPan = floor( sPanX ), sPanF = fract( sPanX ), sSeamOn = step( 0.45, sR.z );
      float sSeam = sSeamOn * ( 1.0 - smoothstep( 0.0, 0.012, min( sPanF, 1.0 - sPanF ) * sPanW ) ) * sFine;
      float sShade = ( signHash( vec2( sPan, floor( sSeed * 4096.0 ) ) ) - 0.5 ) * sSeamOn;
      // (The sheets differ by a shade seen close to, no more: a sheet put in new, or a bigger step, read from across
      // the street as a bright block with ruled edges.)
      float sLocal = clamp( sAge * ( 1.0 + 0.15 * sShade ), 0.0, 1.0 );
      vec3 sC = signTone( diffuseColor.rgb, sLocal, sKeep * ( 1.0 - 0.85 * sLet ) );
      float sBoard = 1.0 - sLet;
      sC *= 1.0 + 0.035 * sShade * sBoard;
      // Old print drifts a little warm on one board, cool on the next.
      sC *= mix( vec3( 1.0 ), mix( vec3( 1.07, 1.0, 0.9 ), vec3( 0.93, 1.0, 1.07 ), sR.y ), 0.6 * sLocal * sBoard );
      // Sun fade: in patches with an edge to them, more of the board the more it faces south; the face, not the letters.
      float sN = signNoise( sQ * vec2( 0.55, 1.4 ) + sSeed * 53.0 ) * 0.65 + signNoise( sQ * vec2( 2.1, 3.7 ) + sSeed * 29.0 ) * 0.35;
      float sPatch = smoothstep( 0.54 - 0.22 * sSun, 0.66 - 0.22 * sSun, sN );
      float sFade = clamp( uSign * sKeep * sLocal * ( 0.14 + 0.5 * sSun ) * ( 0.2 + 0.8 * sPatch ), 0.0, 0.7 ) * sBoard;
      // (Down to half its colour at the most, and no paler: mixed towards white it lay on the board as a milky film.)
      sC = mix( sC, mix( vec3( dot( sC, vec3( 0.2126, 0.7152, 0.0722 ) ) ), sC, 0.5 ) * 1.04, sFade );
      // Dust: along the foot and in the two lower corners, a trace along the other edges, a few blotches; the middle stays clean.
      float sEx = min( sQ.x, sW - sQ.x ), sEy = min( sQ.y, sH - sQ.y );
      float sRim = 0.06 * exp( - min( sEx, sEy ) / 0.02 ) + 0.35 * exp( - ( sEx + sH - sQ.y ) / 0.08 ) + 0.22 * exp( - ( sH - sQ.y ) / 0.05 );
      float sBlot = smoothstep( 0.56, 0.8, signNoise( sQ * vec2( 1.3, 2.3 ) + sSeed * 17.0 + 9.0 ) );
      // (Thin on a dark board, where a film of dust shows as a pale glow round the rim.)
      float sDark = mix( 0.35, 1.0, smoothstep( 0.02, 0.12, dot( sC, vec3( 0.2126, 0.7152, 0.0722 ) ) ) );
      float sDust = uSign * sLocal * sDark * ( 0.02 + 0.2 * sR.x * sBlot + mix( 0.05, sRim, sFine ) );
      vec3 sDustC = mix( vec3( 0.31, 0.27, 0.21 ), vec3( 0.25, 0.26, 0.27 ), sR.w );
      sC = mix( sC, sDustC, clamp( sDust, 0.0, 0.5 ) * ( 1.0 - 0.8 * sLet ) );
      // Dirt: a dark line under the top edge and runs of rain water down from it. How close the runs lie, how many
      // there are, how far they reach and whether there are any at all are this board's own.
      float sTop = exp( - sQ.y / ( 0.03 + 0.06 * sLocal ) );
      float sRuns = step( 0.22, sR.x ), sThr = mix( 0.42, 0.74, sR.y );
      float sX = sQ.x * mix( 2.5, 10.0, sR.z ) + sSeed * 191.0;
      float sLen = sH * mix( 0.3, 1.3, sR.w ) * ( 0.3 + signNoise( vec2( sX * 0.61 + 31.0, 3.5 + sSeed * 40.0 ) ) );
      float sRun = smoothstep( sThr, sThr + 0.2, signNoise( vec2( sX, 0.5 + sSeed * 60.0 ) ) * 0.7 + signNoise( vec2( sX * 3.1, 7.5 + sSeed * 23.0 ) ) * 0.3 ) * ( 1.0 - smoothstep( sLen * 0.25, sLen, sQ.y ) );
      sRun = sRuns * mix( ( 0.3 - 0.3 * sR.y ) * ( 1.0 - 0.6 * sQ.y / sH ), sRun, sFine );
      float sDirt = uSign * sLocal * sqrt( sLocal ) * ( 0.6 * sTop + 0.85 * sRun ) * ( 1.0 - 0.6 * sLet );
      // (On a dark board the runs dry pale, the scale the water leaves; on a light one dark.)
      float sPale = 1.0 - smoothstep( 0.02, 0.09, dot( sC, vec3( 0.2126, 0.7152, 0.0722 ) ) );
      sC = mix( sC, mix( sC * vec3( 0.36, 0.33, 0.29 ), sDustC * 0.75, sPale ), clamp( sDirt, 0.0, 0.75 ) * ( 1.0 - 0.45 * sPale ) );
      sC *= 1.0 - 0.5 * sSeam * ( 0.4 + sLocal ) * sBoard;
      // A matt grain on the gloss of the panel.
      sC *= 1.0 + uSign * 0.07 * sFine * ( 0.3 + sLocal ) * ( signNoise( sQ * 41.0 + sSeed * 7.0 ) - 0.5 );
      diffuseColor.rgb = mix( sWas, sC, sOn );
      // By day what little a board glows is its weathered face; lit after dark it is nearly its own colour again.
      totalEmissiveRadiance = mix( sGlow, mix( sC * 0.28 * ${f(DAY_GLOW)}, signTone( sGlow, sAge, ${f(NIGHT_SHARE)} * sKeep ), uNight ), sOn );
    }`;
}
