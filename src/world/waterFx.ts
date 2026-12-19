import * as THREE from 'three';

// 水和雨这一批（ISSUES B271，12-19，用户：「不要管我以前的裁决，用你的标准把质量做到极致」）：河水颜色和菲涅尔、细波纹和
// 风区、太阳碎光、湿路面映街、软边水洼、积水涟漪、溅点、檐口滴水、雨丝、船的尾迹共用的开关、风和 GLSL。
// 每项一个 URL 开关（`?rwater=0` 等回旧样），开关同时是着色器里的 uniform，页内可以来回切（计时用 window.__waterFx）。

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const flag = (name: string) => params.get(name) !== '0';
const num = (name: string, d: number) => (params.has(name) ? Number(params.get(name)) : d);

/** 每项的开关：1 新样，0 旧样。uniform，着色器按它分支，页内可切。 */
export const FX = {
  /** 河水的颜色、菲涅尔、水体不吃太阳漫反射（?rwater）。 */
  water: { value: flag('rwater') ? 1 : 0 },
  /** 细波纹、风区、倒影被细纹拉成竖向碎条（?rripple）。 */
  ripple: { value: flag('rripple') ? 1 : 0 },
  /** 太阳碎光（?rglint；只在中高档）。 */
  glint: { value: flag('rglint') ? 1 : 0 },
  /** 软边水洼、映街景（?rpuddle）。 */
  puddle: { value: flag('rpuddle') ? 1 : 0 },
  /** 湿路面、湿石板映街景（?rwetcube）。 */
  wetcube: { value: flag('rwetcube') ? 1 : 0 },
  /** 积水里的雨圈（?rpuddlerings）。 */
  rings: { value: flag('rpuddlerings') ? 1 : 0 },
  /** 船的尾迹（?rwake）。 */
  wake: { value: flag('rwake') ? 1 : 0 },
};
/** 不进着色器的开关（脚本里判断）。 */
export const FX_ON = {
  /** 阴雨天把直射太阳压到约 5%（?rrainsun）。 */
  rainSun: flag('rrainsun'),
  /** 雨丝：淡、短、近处淡出、随风斜（?rstreak）。 */
  streak: flag('rstreak'),
  /** 地上的溅点和檐口滴水（?rsplash）。 */
  splash: flag('rsplash'),
  /** 白天下雨招牌、红绿灯在湿地上出倒影条（?rstreakday）。 */
  streakDay: flag('rstreakday'),
  /** 下雨时露天的凳子不坐人（?rrainsit）。 */
  rainSit: flag('rrainsit'),
  /** 驳岸水线以上的湿痕压暗压绿、贴水一道深色水线（?rbank）。 */
  bank: flag('rbank'),
};

/** 品味值（旋钮），都能用同名 URL 参数改。 */
export const WATER_KNOB = {
  /** 水体本身的颜色（不映东西的那一份）。 */
  deep: params.get('rwaterdeep') ?? '#21402f',
  /** 水体吃太阳漫反射的份额（旧样 1）。 */
  sunDiffuse: num('rwatersun', 0.35),
  /** 菲涅尔的正对底值（旧样 0.22，外面再 ×0.88）。 */
  f0: num('rwaterf0', 0.03),
  /** 细波纹的强度。 */
  ripple: num('rripplek', 0.6),
  /** 细纹给倒影的竖向抖动上限（屏幕的份额）。 */
  rippleShake: num('rrippleshake', 0.004),
  /** 太阳碎光的强度、锐度。 */
  glint: num('rglintk', 1), glintPow: num('rglintpow', 900),
  /** 湿路面映街景的强度（菲涅尔之上）、积水映街景的模糊级。 */
  /** 积水雨圈：一格多大（m）、圈最大半径占格的份额（B271 第一版用河面的 0.9 m、0.42）。 */
  ringCell: num('rringcell', 0.28), ringMax: num('rringmax', 0.36),
  wet: num('rwetk', 0.3), puddleLod: num('rpuddlelod', 1.5),
  /** 积水斜看时菲涅尔的上限（B276 ⑤；1 = B271 的不封顶，远处积水满反地平线的白雾）。 */
  poolF: num('rpoolf', 0.5),
  /** 映街时按眼高把反射方向抬高多少（每米眼高；B271 第一版 1/15，是给朝北的坏立方图打的补丁，立方图修好后 0）。 */
  eyeUp: num('rpuddleup', 0),
  /** 湿地、积水映出的街景最暗不低于天色的多少（B271 第一版 0：树冠、背光面在立方图里近黑，积水像泼了沥青）。 */
  mirrorFloor: num('rmirrorfloor', 0.16),
  /** 雨丝的不透明度、长度（m）。 */
  // （B276 ⑩：0.2、`#aab2bb` 时暗背景前也几乎看不见；颜色提到接近阴天天空的亮度，天前仍看不出，暗墙、树前看得出。）
  streakA: num('rstreaka', 0.3), streakLen: num('rstreaklen', 0.5),
  /** 阴雨天直射太阳剩多少（rain=1 时）。 */
  rainSun: num('rrainsunk', 0.05),
};

/**
 * 风（ISSUES B271）：全城一个风向风速，阵风有惯性。目标风速由几层慢噪声给（几十秒一阵），实际风速按一阶滞后追它
 * （时间常数 2.5 s，空气和水面都不会瞬间变），风向慢慢转。水面细纹、风区、雨丝按风吹过的位移平移，风速、风向变了
 * 纹不跳。下雨时风大一些。
 * （B271 复修：第一版把累计风程乘「当时的」风向，风向一转，几千米的风程跟着转，雨丝和细纹整片横扫；细纹的格子还绕
 * 地图原点按风向转，离原点几百米处一秒扫十来米；风程回绕时细纹和风区跳一下。现在位移按每帧真实风向累加成二维量，
 * 在 JS 里按各层自己的格子回绕（双精度），细纹的拉长方向用固定的盛行风向 WIND_FRAME。）
 */
export const WIND = {
  /** 世界坐标（地图 x、y）里的风向（单位向量）和风速（m/s）。 */
  dir: new THREE.Vector2(0.8, 0.6), speed: 2,
  /** 着色器用：xy 风向（地图坐标），z 风速，w 阵风强度 0–1。 */
  uniform: { value: new THREE.Vector4(0.8, 0.6, 2, 0) },
  /** 着色器用：xy 细纹顺风层的平移（格），z 反向层的平移（格），w 未用；都已回绕到 1024 格内。 */
  ripple: { value: new THREE.Vector4() },
  /** 着色器用：风区的平移（m，固定风向坐标系里），回绕到 46×1024、24×1024 m 内。 */
  zone: { value: new THREE.Vector2() },
  /** 风吹过的位移（地图坐标，m），双精度，雨丝按自己的盒子回绕。 */
  drift: new THREE.Vector2(),
};
/** 细纹拉长的方向（地图坐标，固定的盛行风向：风向在它左右 ±0.65 rad 内转）。 */
export const WIND_FRAME = new THREE.Vector2(Math.cos(0.65), Math.sin(0.65));
/** 秒，雨圈、溅点用（不随游戏钟停）。 */
export const FX_TIME = { value: 0 };
let windT = Math.random() * 1000;
const rippleOff = [0, 0, 0], zoneOff = [0, 0];
const wrap = (v: number, m: number) => v - Math.floor(v / m) * m;
const smooth = (t: number) => Math.sin(t * 0.071) * 0.5 + Math.sin(t * 0.193 + 1.3) * 0.3 + Math.sin(t * 0.47 + 2.1) * 0.2;
/** 每帧调：`rain` 0–1。 */
export function updateWind(dt: number, rain: number): void {
  dt = Math.min(dt, 0.1);
  windT += dt;
  FX_TIME.value += dt;
  const base = 1.4 + 1.2 * rain;
  const gust = Math.max(0, smooth(windT)) * (1.6 + 1.4 * rain);
  const target = base + gust;
  WIND.speed += (target - WIND.speed) * (1 - Math.exp(-dt / 2.5));
  const ang = 0.65 + 0.5 * Math.sin(windT * 0.011) + 0.15 * smooth(windT * 0.6 + 40);
  WIND.dir.set(Math.cos(ang), Math.sin(ang));
  // This frame's push, in map metres, and the same in the fixed frame (along WIND_FRAME, across it).
  const dx = WIND.dir.x * WIND.speed * dt, dy = WIND.dir.y * WIND.speed * dt;
  const fx = WIND_FRAME.x, fy = WIND_FRAME.y;
  const along = dx * fx + dy * fy, across = -dx * fy + dy * fx;
  WIND.drift.x += dx; WIND.drift.y += dy;
  // Each layer's own lattice (FINE_RIPPLE_GLSL): wrapped by whole 1024-cell turns of its hash, so nothing jumps.
  rippleOff[0] = wrap(rippleOff[0] + along * 1.6 * 2.2, 1024);
  rippleOff[1] = wrap(rippleOff[1] + across * 1.6 * 3.4, 1024);
  rippleOff[2] = wrap(rippleOff[2] + WIND.speed * dt * 0.15, 1024);
  zoneOff[0] = wrap(zoneOff[0] + along * 0.35, 46 * 1024);
  zoneOff[1] = wrap(zoneOff[1] + across * 0.35, 24 * 1024);
  WIND.ripple.value.set(rippleOff[0], rippleOff[1], rippleOff[2], 0);
  WIND.zone.value.set(zoneOff[0], zoneOff[1]);
  WIND.uniform.value.set(WIND.dir.x, WIND.dir.y, WIND.speed, THREE.MathUtils.clamp(gust / 3, 0, 1));
}

/**
 * 雨点落在水上的圈（ISSUES B82 原在 canals.ts，B271 挪来共用：积水里也有）：一 0.9 m 一格，每格一滴，各有各的时刻；
 * 返回圈的斜率（向外），圈越大越淡。
 */
export const RAIN_RIPPLE_GLSL = `
vec2 rainRipple(vec2 p, float t) {
  vec2 g = p / 0.9, id = floor(g), f = fract(g);
  float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 d = f - (vec2(fract(h * 7.13), fract(h * 3.71)) * 0.6 + 0.2);
  float ph = fract(t * 0.8 + h), r = length(d);
  float ring = (1.0 - smoothstep(0.0, 0.05, abs(r - ph * 0.42))) * (1.0 - ph);
  return ring * d / max(r, 1e-3);
}
// (B271 复修: the drops' rings in a puddle, smaller and thicker on the ground than the canal's: real rings in a puddle
// spread 5-15 cm and die, close together; the canal's 0.9 m cells and 38 cm rings read as stamped circles there.
// cell: m a cell, rmax: the ring's last radius as a share of the cell.)
vec2 dropRing(vec2 p, float t, float cell, float rmax) {
  vec2 g = p / cell, id = floor(g), f = fract(g);
  float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 d = f - (vec2(fract(h * 7.13), fract(h * 3.71)) * 0.5 + 0.25);
  float ph = fract(t * 1.3 + h), r = length(d);
  float ring = (1.0 - smoothstep(0.0, 0.06, abs(r - ph * rmax))) * (1.0 - ph) * (1.0 - ph) * step(0.35, fract(h * 13.7));
  return ring * d / max(r, 1e-3);
}`;

/**
 * 细波纹（ISSUES B271）：带导数的值噪声，两层反向平移（风吹的那层快、回流的那层慢），波长约 0.35 m 和 1.1 m；
 * 再乘一层 30 m 上下的风区（有的地方水面平、像镜子，有的地方起一片细纹，阵风时扩大）。返回水面斜率。
 * 一个像素盖住的水面超过波长时淡出（远处不闪）。
 */
export const FINE_RIPPLE_GLSL = /* glsl */ `
// (Cells taken modulo 1024, so map coordinates in the thousands and a long day's wind still hash with full precision.)
float wfHash(vec2 p) { p = fract(mod(p, 1024.0) * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
vec3 wfNoised(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = wfHash(i), b = wfHash(i + vec2(1.0, 0.0)), c = wfHash(i + vec2(0.0, 1.0)), d = wfHash(i + vec2(1.0, 1.0));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
    du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
float wfValue(vec2 p) { return wfNoised(p).x; }
// wind: xy 风向（地图坐标），z 风速，w 阵风；off: WIND.ripple；zoff: WIND.zone。p 是地图坐标（x, y）。
vec2 fineRipple(vec2 p, vec4 wind, vec4 off, vec2 zoff, float t, out float zone) {
  vec2 wd = vec2(${WIND_FRAME.x.toFixed(5)}, ${WIND_FRAME.y.toFixed(5)}), wn = vec2(-wd.y, wd.x);
  // 风区：顺风拉长的低频斑，随风缓缓移动。
  vec2 zp = (vec2(dot(p, wd), dot(p, wn)) - zoff) / vec2(46.0, 24.0);
  zone = smoothstep(0.32 - 0.18 * wind.w, 0.78, wfValue(zp) * 0.65 + wfValue(zp * 2.3 + 7.1) * 0.35);
  float amp = (0.25 + 0.75 * zone) * clamp(wind.z / 4.0, 0.3, 1.6);
  // 两层细纹：顺风的拉长（垂直风向的方向上更密），反向慢慢走的一层打乱。
  mat2 toW = mat2(wd.x, wn.x, wd.y, wn.y);
  vec2 q1 = toW * p * vec2(2.2, 3.4) - off.xy;
  vec2 q2 = toW * p * vec2(0.7, 1.0) + vec2(mod(t * 0.25, 1024.0), off.z);
  vec3 n1 = wfNoised(q1), n2 = wfNoised(q2 + 3.7);
  // 导数回到地图坐标（toW 是正交的，转置即逆）。
  vec2 g1 = transpose(toW) * (n1.yz * vec2(2.2, 3.4));
  vec2 g2 = transpose(toW) * (n2.yz * vec2(0.7, 1.0));
  return (g1 * 0.05 + g2 * 0.09) * amp;
}`;

/** 让计时脚本页内切开关。 */
if (typeof window !== 'undefined') (window as unknown as { __waterFx: typeof FX }).__waterFx = FX;
