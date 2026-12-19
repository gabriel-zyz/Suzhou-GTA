import * as THREE from 'three';
import { REAL_LAYERS } from './realLook';
import { Facade } from './facadeAtlas';
import { RoofKind } from './types';
import { facadeScans } from './realScans';
import { BUILD_KNOB } from './buildLook';

// 拟真画面（?real=1，ISSUES B192）里靠墙面的那部分光影：檐下的暗带（太阳的檐影第九轮起交给阴影贴图）、墙脚的返潮和接地暗、
// 白墙上从檐口挂下来的水渍。都画在立面着色器里（buildings.ts applyFacadeShader），不加贴图；不带 ?real=1 什么都不改。
// 第九轮：挑出物（阳台、雨棚、空调外机、线脚、招牌）下面的墙上再贴一层从黑到透明的暗带（WallShade，随细节块建和拆），
// 背阴面也看得出东西是挑出来的；挑出物底面压暗；檐下和墙脚的暗、返潮、雨痕都改成直接乘在底色上。
// 第十一轮：墙面的脏旧改用三张扫描的老墙图做底（REAL_DIRT_GLSL：灰泥的霉和水渍、成片霉斑、剥落），檐下、墙脚、窗台下、朝北的面
// 只是「扫描图露出多少」的权重，不再乘匀色；第十轮程序画的雨痕、霉带、返潮带、深浅斑块都删了。街头矮墙（streetFinds）走 oldWallDirt。
//
// 墙顶在哪：立面的 aFUV.y 是离楼脚的米数，墙顶高度片元里原本拿不到。real 下 MeshBuilder 的 aFacade 多带一个分量
// （Surface.top，墙顶离楼脚的米数 ×20；加 LIGHT_EAVE 是只有一道压顶、没有挑檐的墙，加 DEEP_EAVE 是重檐的裙檐、高度给裙檐那一圈；0 是上面没有檐），每顶点多 2 字节。
// 只有 buildings.ts 的 addWall / addShopfront 给它：坡顶房子檐口那几面墙给檐口高，山墙面不给；老房子平顶的瓦压顶给轻的；
// 平顶楼、玻璃幕墙、城墙、地标自己的墙都不给。

const params = new URLSearchParams(location.search);
const num = (name: string, d: number) => (params.has(name) ? Number(params.get(name)) : d);
/** 调参用的旋钮，同名 URL 参数可改（?rweave=…）。 */
export const WALL_KNOB = {
  /** 檐下：天光最暗处剩几成、被真屋檐挡住看不见的那一截（m）。 */
  eave: num('rweave', 0.42), hid: num('rwhid', 0.22),
  /** 墙脚：贴地处天光剩几成、返潮的倍数；雨痕的倍数。 */
  foot: num('rwfoot', 0.5), damp: num('rwdamp', 1), rain: num('rwrain', 1),
  /** 挑出物下面墙上的暗带（WallShade）的倍数；挑出物底面天光剩几成；窗洞里太阳自阴影压掉几成。 */
  /** 墙面扫描脏污（第十一轮）的倍数。 */
  scan: num('rwscan', 1),
  under: num('rwunder', 1), soffit: num('rwsoffit', 0.4), reveal: num('rwreveal', 0.95),
};

/** Metres a picture of the old plaster's scan covers on a wall. */
const WALL_SCAN_M = 3.4;
/** ?rwdbg=1: every facade kind in a colour of its own (which kind is this wall?). */
const DBG = params.get('rwdbg') === '1';

/** Whether the walls carry their top's height to the shader (MeshBuilder's third facade component). */
export const WALL_TOP = REAL_LAYERS >= 2 && params.get('rwall') !== '0';
/**
 * 窗（第十二轮，用户 11-27「先做窗的凹进」）：?rwin=0 关。都在立面着色器里（buildings.ts applyFacadeShader），不加贴图单元：
 *  - 玻璃：图集的光泽图原来只有木格窗标了一半（glassPane 从没标过，ISSUES B94 写的「全白」没做到），普通窗没有反光也不映街景；
 *    real 下 glassPane 标满（facadeAtlas.ts REAL_GLASS），玻璃映街景立方图，每扇窗按位置（开间、楼层、楼的种子）摇出屋里的明暗、
 *    窗帘（不拉、左、右、两边、全拉）和玻璃的一点偏角（REAL_WINDOW_GLSL winPane）。封阳台的玻璃（真几何，GLASS_SEED）同一套。
 *  - 窗洞：视线撞上洞壁时二分找准洞口边，洞壁取洞口外的墙色、带侧向法线；洞里不靠太阳的遮蔽（上沿下暗，越深越暗），
 *    也乘到玻璃的反光上。
 */
export const REAL_WINDOWS = REAL_LAYERS >= 2 && params.get('rwin') !== '0';
/**
 * 外墙玻璃映街景的强度（ISSUES B274）：旧的 1 是 B192 第十三轮在街景立方图六面都朝北的时候定的（B271 复修才修好），
 * 窗里映的一直是北边的暗屋顶和树；立方图对了以后按实拍（pano gq_commons_14：斜看的玻璃大半是天和对面楼的倒影）重定 1.8。
 * `?rglass=0` 回旧值。
 */
const GLASS_NEW = params.get('rglass') !== '0';
export const WIN_KNOB = {
  /** 玻璃映街景的倍数；屋里最暗、最亮剩几成；洞里遮蔽的倍数；洞壁（0 关）。 */
  /** （洞壁默认关：两轮盲看都在近处斜看时画破了，rwinside=1 才画；窗框退进同样默认关，rwinsash=1 才开。） */
  mirror: num('rwinmirror', GLASS_NEW ? 1.8 : 1), dark: num('rwindark', 0.3), light: num('rwinlight', 0.8), occ: num('rwinocc', 1), side: num('rwinside', 0),
  /** 试验开关：墙面高度的一次判断（rwinwall=0 关）、深洞斜看加步数（rwinsteps=0 关）、洞里的太阳自阴影（rwinsun=0 关）；窗框退进在 facadeAtlas.ts（rwinsash=0 关）。 */
  wall: num('rwinwall', 1), steps: num('rwinsteps', 1), sun: num('rwinsun', 1),
};
/** An untextured face's seed that marks it as window glass (封阳台的玻璃, buildings.ts addEnclosedBalconies): its aFUV counts the panes. */
export const GLASS_SEED = 779;
/**
 * What shows behind a pane, window by window (`wq`: the bay, the storey, the building's seed, so a house taken away
 * changes no other, ISSUES B134): the room darker or lighter, a curtain drawn from one side, from both, right across
 * or not at all (`home`: 0 for offices, shops and curtain walls, which get no curtains, all but the same room behind
 * every bay and no tilt: bay by bay a curtain wall came out in patches), and the pane's own slight tilt (no two panes
 * of a wall mirror quite the same piece of the street). `lx` is how far across the bay (0..1), `px` a pixel there,
 * `folds` the curtain's folds in radians a bay (they fade out where a fold is under some eight pixels, before they could
 * shimmer).
 */
export const REAL_WINDOW_GLSL = `
        vec3 winPane(vec3 glass, vec3 wq, float lx, float px, float folds, float home, out vec3 tilt) {
          float aw = px * 1.5 + 0.003, fine = 1.0 - smoothstep(0.5, 1.2, px * folds);
          float wA = facadeHash(wq + vec3(0.0, 0.0, 23.0)), wB = facadeHash(wq + vec3(0.0, 0.0, 29.0)), wC = facadeHash(wq + vec3(0.0, 0.0, 31.0));
          tilt = (vec3(wA, wB, wC) - 0.5) * 0.06 * home;
          vec3 room = glass * mix(mix(0.85, 1.0, wB), mix(${WIN_KNOB.dark.toFixed(3)}, ${WIN_KNOB.light.toFixed(3)}, wB), home);
          float xc = mix(0.3, 0.7, wC), gap = mix(0.05, 0.16, wC);
          float cur = wA < 0.32 ? 0.0
            : wA < 0.52 ? 1.0 - smoothstep(xc - aw, xc + aw, lx)
            : wA < 0.72 ? smoothstep(xc - aw, xc + aw, lx)
            : wA < 0.9 ? smoothstep(gap - aw, gap + aw, abs(lx - 0.5))
            : 1.0;
          float hue = fract(wB * 7.31);
          vec3 cloth = hue < 0.45 ? vec3(0.80, 0.78, 0.72) : hue < 0.7 ? vec3(0.66, 0.70, 0.76) : hue < 0.88 ? vec3(0.76, 0.66, 0.54) : vec3(0.55, 0.62, 0.56);
          cloth *= (0.86 + 0.14 * fine * sin(lx * folds + wB * 40.0)) * 0.5;
          return mix(room, cloth, cur * 0.92 * home);
        }`;

/** Added to a wall top's code: a tiled coping only, no eaves standing out (half the band, a hand's width of sun shadow). */
export const LIGHT_EAVE = 32768;
/** Added to the code: a double-eaved hall's skirt roof (重檐), 1.8 m out and a metre down, at the height carried. */
export const DEEP_EAVE = 16384;
/** A wall top's height (m over the building's foot) as the vertex carries it. */
/** Added to the code: a landmark's own wall of an ordinary kind (文庙's red and the temples' yellow street walls), which keeps its colour clear of the scanned dirt. */
export const NO_DIRT = 8192;
export const wallTopCode = (top: number, light = false, deep = false): number => (top > 0 ? Math.min(NO_DIRT - 1, Math.round(top * 20)) + (light ? LIGHT_EAVE : 0) + (deep ? DEEP_EAVE : 0) : 0);

/**
 * The eaves over each edge of a building's ring under a pitched roof `g` whose walls end at `h`: the walls along the
 * roof under its eaves; a gable roof's end walls, which run on up into the gable, none.
 */
export function eavesOver(ring: number[], g: number[], h: number): ((edge: number) => number) | undefined {
  if (!WALL_TOP) return undefined;
  // (重檐: the skirt roof round the walls lower down is what shades the wall the street sees, addPitchedRoof's addSkirt.)
  if (g[5] === RoofKind.DoubleHipGable || g[5] === RoofKind.DoubleHip) { const skirt = wallTopCode(h * (g[5] === RoofKind.DoubleHip ? 0.55 : 0.62), false, true); return () => skirt; }
  const code = wallTopCode(h);
  if (g[5] !== RoofKind.Gable) return () => code;
  const ux = Math.cos(g[2]), uy = Math.sin(g[2]), n = ring.length / 2;
  return (edge) => {
    const j = (edge + 1) % n;
    const dx = ring[j * 2] - ring[edge * 2], dy = ring[j * 2 + 1] - ring[edge * 2 + 1];
    const len = Math.hypot(dx, dy);
    // (The edge's normal along the roof's axis: a gable end.)
    return len > 1e-3 && Math.abs((dy * ux - dx * uy) / len) > 0.7 ? 0 : code;
  };
}

/** A flat-topped old house's tiled coping over every wall. */
export const copingOver = (top: number): ((edge: number) => number) | undefined => (WALL_TOP ? () => wallTopCode(top, true) : undefined);

const kinds = (...k: number[]) => `(${k.map((v) => `facadeKind == ${v}`).join(' || ')})`;
// Whitewash and pale render show damp and streaks the most; brick, cement and stone less; shopfronts and tiles least.
const WHITE_KINDS = kinds(Facade.TradSide, Facade.TradHouse, Facade.TempleSide, Facade.Xincun, Facade.XincunSide, Facade.WallPlain,
  Facade.TradVacant, Facade.TradShopWhite, Facade.CivicWhite, Facade.TradTimber);
const ROUGH_KINDS = kinds(Facade.BrickSide, Facade.WallCement, Facade.CivicStone, Facade.Colonial, Facade.Ashlar, Facade.ChurchGrey,
  Facade.ChurchPink, Facade.ChurchRed, Facade.Substation, Facade.ToiletOld);
// The scanned dirt (round 11) is for the ordinary town: the temples', civic buildings' and churches' own walls keep
// the colours their landmarks were given.
const LANDMARK_KINDS = kinds(Facade.TempleSide, Facade.CivicWhite, Facade.CivicStone, Facade.Colonial, Facade.Ashlar, Facade.ChurchGrey, Facade.ChurchPink, Facade.ChurchRed);
/** GLSL (a bool, of facadeKind and vFacade): whether this wall takes the scanned dirt of years, and so loses most of the facade shader's own painted streaks and damp. */
export const REAL_DIRT_ON = WALL_TOP && WALL_KNOB.scan > 0 ? `((${WHITE_KINDS} || ${ROUGH_KINDS}) && !${LANDMARK_KINDS} && mod(mod(vFacade.z + 0.5, ${LIGHT_EAVE}.0), ${DEEP_EAVE}.0) < ${NO_DIRT}.0)` : 'false';

/**
 * Spliced in at the end of the facade shader's wall weathering (in scope: fy metres up the wall, xm metres along it,
 * seed, fade, facadeKind, fresh; facadeCavity scales the sky's light, facadeSun the sun's).
 */
export function realWallShade(): string {
  if (!WALL_TOP) return '';
  const white = WHITE_KINDS, rough = ROUGH_KINDS;
  const glass = kinds(Facade.GlassWall, Facade.GlassBrick, Facade.Renheng);
  const f = (v: number) => v.toFixed(3);
  return `
            {
              bool rwWhite = ${white}, rwRough = ${rough}, rwGlass = ${glass};
              // ---- The foot. Where the wall meets the ground it sees half the sky: the sky's light falls away over the
              // last half metre (the wall's share of the contact shadow; the ground's is the screen-space pass's).
              if (!rwGlass) {
                facadeCavity *= mix(${f(WALL_KNOB.foot)}, 1.0, smoothstep(0.0, 0.6, fy));
                diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 0.45, fy));
                // Splashed dirt in the lowest hand's width.
                diffuseColor.rgb *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.16, fy));
              }
              // ---- Under the eaves (vFacade.z: the wall top's height, 0 where nothing stands out over the wall).
              float rwCode = vFacade.z;
              bool rwLight = rwCode >= ${LIGHT_EAVE.toFixed(1)} - 0.5;
              float rwCode2 = mod(rwCode + 0.5, ${LIGHT_EAVE.toFixed(1)});
              bool rwDeep = rwCode2 >= ${DEEP_EAVE.toFixed(1)};
              float rwTop = mod(mod(rwCode2, ${DEEP_EAVE.toFixed(1)}), ${NO_DIRT.toFixed(1)}) / 20.0;
              // (How far the eaves stand out, and how much of the wall top they hide from the street.)
              float rwHid = rwDeep ? 1.0 : rwLight ? 0.0 : ${f(WALL_KNOB.hid)};
              bool rwEaved = rwTop > 0.5 && fy < rwTop + 0.05 && !rwGlass;
              float rwD = rwEaved ? max(rwTop - rwHid - fy, 0.0) : 99.0;
              if (rwEaved) {
                // The eaves keep the sky off the top of the wall: darkest right under them, gone 0.4-0.8 m down
                // (the depth wandering along the wall), a faint tail for two metres.
                float rwDepth = (0.55 + 0.5 * facadeNoise(vec2(xm * 0.3, 0.0), seed + 47.0)) * (rwLight ? 0.4 : rwDeep ? 2.2 : 1.0);
                float rwSky = smoothstep(0.0, rwDepth, rwD);
                float rwDark = rwLight ? ${f(0.5 + 0.5 * WALL_KNOB.eave)} : rwDeep ? ${f(0.8 * WALL_KNOB.eave)} : ${f(WALL_KNOB.eave)};
                facadeCavity *= mix(rwDark, 1.0, rwSky * (0.5 + 0.5 * rwSky)) * (1.0 - (rwLight ? 0.0 : 0.12) * (1.0 - smoothstep(0.0, 2.4, rwD)));
                diffuseColor.rgb *= mix(rwLight ? 0.86 : 0.62, 1.0, rwSky);
              }
              // ---- The dirt of years, from a scan of old plaster (round 11, REAL_DIRT_GLSL below).
              bool rwOwn = ${LANDMARK_KINDS} && mod(mod(vFacade.z + 0.5, ${LIGHT_EAVE}.0), ${DEEP_EAVE}.0) < ${NO_DIRT}.0 && !rwGlass;
              if (${REAL_DIRT_ON} || rwOwn) {
                // Not over the windows and doors painted in the picture, nor (on whitewash) what else is painted on the
                // wall: the washing on its poles, the signs (anything coloured; by brightness only the dark openings, the grey paint of a 新村 wall being no brighter than an AC unit).
                float rwLum = dot(facadeTex.rgb, vec3(0.333));
                float rwSat = max(facadeTex.r, max(facadeTex.g, facadeTex.b)) - min(facadeTex.r, min(facadeTex.g, facadeTex.b));
                float rwOpen = max(facadeGloss, 1.0 - smoothstep(0.2, 0.4, rwLum) * (rwWhite ? 1.0 - smoothstep(0.09, 0.2, rwSat) : 1.0));
                // Under a window's sill the rain runs down the wall as it does under the eaves: glass in the picture a hand
                // or two above this point (the gloss painted with the atlas, within the bay's own cell).
                vec2 rwUp = vec2(0.0, 1.0 / (storeyM * grid.y)), rwCellTop = (cell + 1.0 - inset) / grid;
                float rwSill = page2 ? max(texture2D(uGlossMap2, min(rUv + 0.3 * rwUp, rwCellTop)).r, texture2D(uGlossMap2, min(rUv + 0.75 * rwUp, rwCellTop)).r)
                  : max(texture2D(uGlossMap, min(rUv + 0.3 * rwUp, rwCellTop)).r, texture2D(uGlossMap, min(rUv + 0.75 * rwUp, rwCellTop)).r);
                float rwBelow = mix(rwD, min(rwD, 0.3), smoothstep(0.2, 0.6, rwSill) * (1.0 - rwOpen));
                // How old: a dice of the house's own (the garden and yard walls, whose seeds are few, by the place instead);
                // the lanes'
                // old grade (b.ow) always old; a wall whitewashed lately nearly clean.
                bool rwYard = facadeKind == ${Facade.WallPlain} || facadeKind == ${Facade.WallCement};
                float rwDice = rwYard ? smoothstep(0.22, 0.78, facadeNoise(vLampW.xz / 22.0, 131.0)) : facadeHash(vec3(seed, 7.0, 131.0));
                float rwAge = rwAgeOf(rwDice);
                if (oldWear) rwAge = max(rwAge, 0.85);
                if (fresh) rwAge *= 0.3;
                if (rwOwn) rwAge = 0.2;
                diffuseColor.rgb *= rwDirt(uWallDetail, vec2(xm, fy), rwBelow, rwWhite ? 0.45 : 0.0, seed, vLampN, (rwOwn ? 0.4 : rwWhite ? 1.0 : 0.8) * (1.0 - rwOpen) * (fresh ? 0.5 : 1.0), 1.0, rwWhite && !fresh && !rwOwn ? 1.0 - rwOpen : 0.0, rwAge);
              }
              ${DBG ? 'diffuseColor.rgb = vec3(facadeHash(vec3(float(facadeKind), 1.0, 0.0)), facadeHash(vec3(float(facadeKind), 2.0, 0.0)), float(facadeKind) / 80.0);' : ''}
            }`;
}

/**
 * GLSL: the dirt of years on a wall, from three scans of old walls (layer 1 of the facades' array texture `tex`,
 * realScans.ts SCAN.walls; each 1 = clean, darker = dirt): R old plaster with its mould, moss and runs of water, G
 * mould in blotches, B whitewash come off the render.
 * Where the wall is likelier dirty (under the eaves, at the foot, on the side the sun never dries, in broad patches
 * the blotches' scan gives at wall size) more of the scans shows: the weight lowers the threshold over which their
 * dark parts come through, so the edge of every dirty zone is the scans' own ragged shapes, not a line.
 * `wm`: metres along and up the wall; `below`: metres under the eaves (99: none over it); `base`: the plinth's height;
 * `n`: the world normal; `k`: how much of it this wall shows (1 old whitewash); `eaveK`: the eaves' share; `peelK`:
 * whether whitewash peels off it. Returns what to multiply the base colour by.
 */
/**
 * B272 ⑧ (materials 1.6 ②): the dirt's colours moved away from their grey by BUILD_KNOB.wallHue (1 as before): the
 * mould and the damp green-grey, the runs under the eaves tea-brown, as on 仓街 and 平江路's old walls, not a plain
 * shadow. GLSL vec3.
 */
const hue = (c: [number, number, number], warm?: [number, number, number]): string => {
  const k = BUILD_KNOB.wallHue, y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const t = warm ? Math.min(1, Math.max(0, (k - 1) / 1.2)) : 0;
  const d = warm ? c.map((v, i) => v + (warm[i] - v) * t) : c.map((v) => y + (v - y) * k);
  return `vec3(${d.map((v) => Math.min(1, Math.max(0, v)).toFixed(3)).join(', ')})`;
};

export const REAL_DIRT_GLSL = `
float rwHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float rwNoise(vec2 p, float seed) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rwHash(vec3(i, seed)), rwHash(vec3(i + vec2(1.0, 0.0), seed)), u.x), mix(rwHash(vec3(i + vec2(0.0, 1.0), seed)), rwHash(vec3(i + vec2(1.0, 1.0), seed)), u.x), u.y);
}
// How old a wall looks, from a dice 0-1: about four in ten nearly clean (a little at the foot and under the eaves
// and a light unevenness all over, never a new wall), four middling, two very old.
float rwAgeOf(float u) {
  return u < 0.4 ? 0.3 + 0.12 * u / 0.4 : u < 0.8 ? 0.5 + 0.2 * (u - 0.4) / 0.4 : 0.85 + 0.15 * (u - 0.8) / 0.2;
}
vec3 rwDirt(sampler2DArray tex, vec2 wm, float below, float base, float seed, vec3 n, float k, float eaveK, float peelK, float age) {
  // (Each face of each house its own: the metres start at 0 on every wall.)
  float face = floor(atan(n.z, n.x) * 1.91 + 0.5);
  float s2 = seed + face * 17.0;
  vec2 off = vec2(rwHash(vec3(seed, face, 81.0)), rwHash(vec3(seed, face, 83.0)));
  // (North is -z: the scene's z is the map's -y.)
  float north = clamp(0.5 - 0.5 * n.z, 0.0, 1.0);
  // (A house's faces a little apart in age, the side the sun never dries the older.)
  float old = clamp(age + 0.3 * (rwHash(vec3(face, seed, 97.0)) - 0.5) + 0.16 * (north - 0.5), 0.0, 1.0);
  vec2 q = wm / ${WALL_SCAN_M.toFixed(2)} + off;
  // The plaster: two takes of the scan (one mirrored and a little larger), patched together by a noise, so no tile
  // shows; a mip level softer than the footprint asks, so its specks do not pepper the wall.
  float a = texture(tex, vec3(q, 1.0), 1.2).r, b = texture(tex, vec3(0.37 - q.x * 0.73, q.y * 0.73 + 0.61, 1.0), 1.2).r;
  float fine = 1.0 - mix(a, b, smoothstep(0.35, 0.65, rwNoise(wm * 0.45, s2 + 85.0)));
  // The runs of water: the same scan drawn out five times its height.
  float run = 1.0 - texture(tex, vec3(q.x * 1.4 + off.y, q.y * 0.2, 1.0), 0.5).r;
  // The blotches: 6 m a picture for the mould's own patches, and 26 m for which parts of a wall are the dirty ones.
  float blot = 1.0 - texture(tex, vec3(q * 0.55 + off.yx * 3.0, 1.0)).g;
  float big = 1.0 - texture(tex, vec3(q * 0.13 + off * 5.0, 1.0)).g;
  // The foot: damp rising to a height of its own on every face, wandering along the wall.
  float footDice = rwHash(vec3(face, 43.0, seed)), footDeep = 0.45 + 1.1 * rwHash(vec3(seed, 45.0, face));
  float footH = (0.3 + 2.0 * footDice * footDice) * (0.6 + 0.8 * north) * (0.4 + 1.2 * rwNoise(vec2(wm.x * 0.5, 0.0), s2 + 41.0));
  float foot = 1.0 - smoothstep(0.0, footH, wm.y - base);
  // Under the eaves: a band whose depth wanders along the wall and hangs lower where the water runs.
  float eaveD = 0.3 + 2.0 * rwNoise(vec2(wm.x * 0.35, 0.0), s2 + 65.0);
  // (The band along the eaves broken: stretches of it deep, stretches nearly gone.)
  float eaveOn = 0.25 + 0.75 * smoothstep(0.3, 0.62, rwNoise(vec2(wm.x * 0.6, 0.0), s2 + 67.0));
  float under = max(below - 0.7 * eaveD * smoothstep(0.3, 0.75, run), 0.0);
  float eave = (1.0 - smoothstep(0.0, eaveD, under)) * eaveK;
  // What shows of the scans: on most walls the foot and the eaves only; the broad patches across the middle of a
  // wall come with age.
  float w = mix(0.16, 0.34, old) + mix(0.35, 1.0, old) * (big - 0.3) + mix(0.45, 0.75, old) * foot * footDeep + mix(0.5, 0.9, old) * eave;
  w = clamp(w * k * ${WALL_KNOB.scan.toFixed(3)}, 0.0, 0.85);
  float t = 0.66 * (1.0 - w);
  float near = clamp((fine - t) / (1.0 - t), 0.0, 1.0) * (0.4 + 0.9 * w);
  // (Far off the scan has averaged to its mean and nothing would pass the threshold: the zone's own mean there,
  // and no specks a pixel across to shimmer.)
  float far = w * w * 0.5;
  float amt = mix(near, far, smoothstep(0.025, 0.1, fwidth(wm.x)));
  vec3 tint = mix(${hue([0.34, 0.35, 0.33])}, ${hue([0.27, 0.33, 0.24])}, clamp(0.8 * foot + 0.35 * north, 0.0, 1.0));
  vec3 m = mix(vec3(1.0), tint, min(amt, 0.9));
  // The mould's blotches, black-grey: only the darkest of them on a clean stretch, most of them on a dirty one.
  float bt = 0.8 * (1.0 - w);
  m *= mix(vec3(1.0), ${hue([0.26, 0.28, 0.26])}, smoothstep(bt - 0.08, bt + 0.3, blot) * (0.35 + 0.6 * blot) * min(1.0, 0.25 + w));
  // Under the eaves the wall gone grey-black in a band, the runs hanging from it two or three times as far down.
  float kk = min(k, 1.0) * eaveK;
  m *= mix(vec3(1.0), ${hue([0.33, 0.35, 0.33])}, (1.0 - smoothstep(0.0, 0.5 * eaveD, under)) * mix(0.4, 0.7, old) * (0.55 + 0.45 * blot) * eaveOn * kk);
  m *= mix(vec3(1.0), ${hue([0.42, 0.44, 0.42], [0.47, 0.42, 0.35])}, smoothstep(0.35, 0.75, run) * (1.0 - smoothstep(0.0, 2.2 * eaveD + 0.5, below)) * mix(0.45, 0.8, old) * kk);
  // The damp at the foot: a wash spreading up from the ground, grey-green, deeper where the blotches are.
  m *= mix(vec3(1.0), ${hue([0.52, 0.57, 0.48])}, foot * foot * mix(0.2, 0.5, old) * footDeep * (0.5 + 0.7 * blot) * min(k, 1.0));
  // The whitewash come off in places, the grey render under it showing: only on the very old walls, in small patches
  // whose edges are the scan's own.
  if (peelK > 0.0) {
    float peel = 1.0 - texture(tex, vec3(q * 1.5 + off.yx * 7.0, 1.0)).b;
    float prone = smoothstep(0.62, 0.8, rwNoise(wm * 0.21, s2 + 91.0) + 0.3 * foot + 0.25 * (w - 0.3)) * smoothstep(0.55, 0.8, old);
    m *= mix(vec3(1.0), vec3(0.6, 0.58, 0.54) * (1.15 - 0.5 * peel), smoothstep(0.3, 0.45, peel) * prone * peelK * (1.0 - smoothstep(0.1, 0.3, fwidth(wm.x))));
    ${BUILD_KNOB.peel ? `// (B272 ⑧: the whitewash has a thickness: just inside a bare patch's top edge, under the coat's lip, a shadow
    // from the sky over it, so the patches read as come off and not painted on; near to only.)
    if (prone > 0.01 && fwidth(wm.x) < 0.03) {
      float peelUp = 1.0 - texture(tex, vec3((q + vec2(0.0, ${(0.025 / WALL_SCAN_M).toFixed(4)})) * 1.5 + off.yx * 7.0, 1.0)).b;
      float lip = max(0.0, smoothstep(0.3, 0.45, peel) - smoothstep(0.3, 0.45, peelUp));
      m *= 1.0 - 0.5 * lip * prone * peelK;
    }` : ''}
  }
  // (The oldest wall keeps its clean places: never black all over.)
  return max(m, vec3(0.3));
}`;

/**
 * Spliced in after the facade kinds' block, for the plain coloured pieces with no facade (the houses' plinths, the
 * shopfronts' piers, steps, columns): no height up the wall there, so the world's own, and only near the town's
 * ground level (what stands on a bridge or a hill is left alone): the sky's light falling away to the ground.
 */
export function realFootShade(): string {
  if (!WALL_TOP) return '';
  return ` else if (abs(vLampN.y) < 0.5 && vLampW.y > -0.3 && vLampW.y < 0.6) {
          // (Fading in from below too: a plinth or a bank's pier running on down under the ground level gets no line across it.)
          float rwIn = smoothstep(-0.3, -0.02, vLampW.y);
          facadeCavity *= mix(1.0, mix(${WALL_KNOB.foot.toFixed(3)}, 1.0, smoothstep(0.0, 0.35, vLampW.y)), rwIn);
          diffuseColor.rgb *= mix(1.0, mix(0.7, 1.0, smoothstep(0.02, 0.3, vLampW.y)), rwIn);
        }
        // The undersides of what stands out (a balcony's slab, a canopy, the eaves' soffit, an AC unit's bottom, a deck):
        // they see the ground, not the sky, and ?real=1 lights the ground's side warm and bright (realLook.ts realLight),
        // which washed them out as bright as the wall. Most of that light off them, and their colour down a little.
        if (vLampN.y < -0.5) {
          facadeCavity *= ${WALL_KNOB.soffit.toFixed(3)};
          diffuseColor.rgb *= 0.8;
        }`;
}

/** ?real=1: the walls' small parts (balconies, canopies, AC units, ledges, pipes) cast the sun's shadow onto the wall; without it they never did, and a sunlit front read as flat (ISSUES B192 round 9). `?rwcast=0` turns it off. */
export const REAL_DETAIL_SHADOWS = REAL_LAYERS >= 2 && params.get('rwcast') !== '0';

/**
 * The dark bands on the walls under what stands out from them (round 9): quads a hair off the wall, black fading to
 * clear, drawn after the walls with no depth written. One mesh a detail chunk (buildings.ts BuildingDetails), so they
 * come and go with the balconies and canopies that shade the wall; nothing of it without ?real=1.
 */
export class WallShade {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  get mark(): number { return this.pos.length; }
  get empty(): boolean { return !this.pos.length; }
  lift(mark: number, dy: number): void { for (let i = mark + 1; i < this.pos.length; i += 3) this.pos[i] += dy; }
  /** A quad a, b, c, d (round its edge) with how dark each corner is, 0-1. */
  quad(a: THREE.Vector3, ka: number, b: THREE.Vector3, kb: number, c: THREE.Vector3, kc: number, d: THREE.Vector3, kd: number): void {
    for (const [p, k] of [[a, ka], [b, kb], [c, kc], [a, ka], [c, kc], [d, kd]] as const) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(255, 255, 255, Math.round(255 * Math.min(1, Math.max(0, k * WALL_KNOB.under))));
    }
  }
  build(): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.col), 4, true));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, shadeMaterial());
    mesh.matrixAutoUpdate = false;
    // (After the walls and the other see-through things at the wall's own depth: the signs' glow, the shops' glass.)
    mesh.renderOrder = 1;
    return mesh;
  }
}

let shadeMat: THREE.MeshBasicMaterial | null = null;
function shadeMaterial(): THREE.MeshBasicMaterial {
  shadeMat ??= new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  return shadeMat;
}

/** Where the bands being laid go: set by BuildingDetails while it builds a chunk under ?real=1, null otherwise (then every call below does nothing). */
let sink: WallShade | null = null;
export const WALL_SHADE = REAL_LAYERS >= 2 && params.get('rwunder') !== '0';
export function shadeInto(s: WallShade | null): void { sink = s; }

/** Off the wall by this much (m), in front of the plinth (4 cm) and the lifted stripes. */
const OFF = 0.045;
/**
 * A band on the wall (a → along (ux, uy), outward (nx, ny)) from t0 to t1 at height z, darkest (`k`) at z and clear
 * `reach` further down (up, if negative); beyond either end it fades out over `ends`.
 */
export function shadeBand(ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, t0: number, t1: number, z: number, reach: number, k: number, ends = 0.3): void {
  if (!sink || t1 - t0 < 0.05) return;
  const P = (t: number, h: number) => new THREE.Vector3(ax + ux * t + nx * OFF, h, -(ay + uy * t + ny * OFF));
  const z1 = z - reach;
  sink.quad(P(t0, z), k, P(t1, z), k, P(t1, z1), 0, P(t0, z1), 0);
  if (ends > 0) {
    sink.quad(P(t0 - ends, z), 0, P(t0, z), k, P(t0, z1), 0, P(t0 - ends, z1), 0);
    sink.quad(P(t1, z), k, P(t1 + ends, z), 0, P(t1 + ends, z1), 0, P(t1, z1), 0);
  }
}
/** A band beside something standing out, from z0 to z1 up the wall: darkest (`k`) at t, clear at t + width (to the left if negative). */
export function shadeSide(ax: number, ay: number, ux: number, uy: number, nx: number, ny: number, t: number, width: number, z0: number, z1: number, k: number): void {
  if (!sink) return;
  const P = (tt: number, h: number) => new THREE.Vector3(ax + ux * tt + nx * OFF, h, -(ay + uy * tt + ny * OFF));
  sink.quad(P(t, z0), k, P(t + width, z0), 0, P(t + width, z1), 0, P(t, z1), k);
}

/**
 * ?real=1: the scanned dirt of years on the plastered walls of a material that is not the facades' (streetFinds.ts'
 * low walls, 廖家巷's long white one): its vertices carry `aWear` (metres up the wall's face, the wall's height; 0, 0
 * for everything else in the batch); the metres along the wall are the world's own, across the face's normal.
 */
export function oldWallDirt(material: THREE.Material, anisotropy: number): void {
  if (!WALL_TOP) return;
  const tex = facadeScans(anisotropy);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRwScan = tex;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aWear;\nvarying vec2 vRwWear;\nvarying vec3 vRwW;\nvarying vec3 vRwN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRwWear = aWear;\nvRwW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRwN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2DArray uRwScan;\nvarying vec2 vRwWear;\nvarying vec3 vRwW;\nvarying vec3 vRwN;\n${REAL_DIRT_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vRwWear.y > 0.0 && abs(vRwN.y) < 0.5) {
          vec3 rwN = normalize(vRwN);
          float rwX = dot(vRwW.xz, vec2(-rwN.z, rwN.x));
          // (The foot: the sky's light falls away to the ground, as on the facades.)
          diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 0.45, vRwWear.x));
          diffuseColor.rgb *= rwDirt(uRwScan, vec2(rwX, vRwWear.x), max(vRwWear.y - vRwWear.x, 0.0), vRwWear.y > 2.5 ? 0.45 : 0.28, 3.0, rwN, 1.0, 0.8, 1.0, rwAgeOf(smoothstep(0.22, 0.78, rwNoise(vRwW.xz / 22.0, 131.0))));
        }`);
  };
}
