import * as THREE from 'three';

// 拟真画面（用户 11-25：以一段实拍感的视频为目标；ISSUES B192）。11-26 用户定为默认画面：不带参数就装上，
// 带 ?real=0 回到原来的画面（这里什么都不改）。做的事分三层，都只动「光怎么照、颜色怎么出」，不动模型：
//   1. 光和成像：太阳对天光的比例拉开（晒到的铺地接近白、背阴处被天空补成蓝灰，不死黑）；天空淡、地平线发白；
//      后处理里按距离和高度加一层亮的空气（grade.ts 的 AIR）；阴影离投影物越远越虚；去掉局部锐化和加出来的反差，
//      饱和度降下来。
//   2. 材质：所有受光的面，底色去一点饱和，再按世界坐标乘一层几米到十几米的明暗斑驳，没有一块面是匀的纯色。
//   3. 树：树冠的绿往橄榄色压暗（props.ts 里按这里的 REAL 取色），背光时叶子透一点光。
// 软阴影的查影函数来自 11-18 的试做（分支 worktree-agent-a5e4e18c850d59849 的 light2.ts）。

const params = new URLSearchParams(location.search);
// (The default picture since 11-26, the user's decision; `?real=0` gives the picture as it was before.)
export const REAL = params.get('real') !== '0';
/** ?real=1&reallayers=1|2|3：只开到第几层（出分层对照图用），默认 3。 */
export const REAL_LAYERS = REAL ? Number(params.get('reallayers') ?? 3) : 0;

/** Residential fittings on commercial facades, kept switchable for same-camera comparisons. */
export const RESIDENTIAL_BALCONIES_ONLY = REAL && params.get('rhomebalcony') !== '0';
export const INDIVIDUAL_AC = REAL && params.get('racunits') !== '0';
export const SIDE_WINDOW_PAINT = REAL && params.get('rsidepaint') !== '0';
export const REAL_GLAZING = REAL_LAYERS >= 2 && params.get('rwin') !== '0' && params.get('rglazing') !== '0';
export const NIGHT_MULLIONS = REAL_GLAZING && params.get('rnightmullions') !== '0';

export const WINDOW_WALL_TRIAL = REAL_LAYERS >= 2 && params.get('rwin') !== '0' && params.get('rwinmesh') === '1';
export const WOOD_LATTICE = REAL && params.get('rlattice') !== '0';
/**
 * The trees' own sun (realTrees.ts leafSun / farSun, props.ts leafMaterial's wrap): their line
 * 「getDirectionalLightInfo( directionalLight, directLight );」 is still inside 「#include <lights_fragment_begin>」 when
 * onBeforeCompile runs, so none of the three has ever matched (ISSUES B192 着色器替换清点). Off unless `?rtreelight=1`:
 * the crowns' colours were set with it dead, and switched on it lost two blind rounds (11-30, B192 树光两轮).
 */
export const TREE_LIGHT = REAL && params.get('rtreelight') === '1';
/** Writes the light loop out in the shader, so a replace on a line inside it can match (the chunk as it is now, cascades.ts's lookup in it). */
export const unrollLights = (fs: string): string =>
  TREE_LIGHT ? fs.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin) : fs;

const num = (name: string, d: number) => (params.has(name) ? Number(params.get(name)) : d);
/** 背阴处不发深蓝的那组改动（KNOB.sky、env、envSat）；`?rshade=0` 回旧样。 */
const SHADE_NEW = params.get('rshade') !== '0';
/** 近处阴影边的台阶（ISSUES B270）：1（默认）两个提前返回改成连续过渡；0 旧样。 */
const SHADOW_EDGE = Number(params.get('rshedge') ?? 1);
/** 夜里像真实夜景的那组（ISSUES B274）：夜间曝光、夜里天光、灯光的匀底都压下去；`?rnight=0` 回旧样。 */
export const NIGHT_NEW = params.get('rnight') !== '0';
/**
 * 空气透视照实拍定浓度（ISSUES B274）：人民路北望的照片（pano gq_commons_14，晴天下午）五百米外的树仍是 (37,40,29)，
 * 天是 (214,223,223)，几乎没被冲淡；旧的 0.0027（B192 第七轮）三百米就盖掉四成多，街尾化成白色。新浓度 0.0007
 * （能见度约 5.6 km，苏州常见的晴天），早晚湿、阴天雨天浓（main.ts setAir 的倍数）。`?rhaze=0` 回旧样。
 */
export const HAZE_NEW = params.get('rhaze') !== '0';
/** 调参用的旋钮，都能用同名的 URL 参数改（?rsun=…）。 */
export const KNOB = {
  /** 太阳强度的倍数、天光的倍数、环境贴图的倍数。 */
  sun: num('rsun', 1.3), sky: num('rsky', SHADE_NEW ? 1.2 : 0.75), env: num('renv', SHADE_NEW ? 0.7 : 0.4),
  /**
   * 环境贴图给漫反射的那一份留多少饱和度（1 原样）、光滑面映天的倍数（1 原样）。12-18（ISSUES B270）：背阴处的深蓝来自
   * 环境贴图的天顶色（#3f96ff×1.45）直接当漫反射光用；漫反射那份去饱和（0.15），镜面反射里的天还是蓝的。天光 0.75→1.2、
   * 环境 0.4→0.7 让背阴亮到晒到处的四分之一上下（照片约 3.4 倍）；立面玻璃（REAL_ENV_GLOSS_KEEP）的映天折回 0.4 时的强度。
   * `?rshade=0` 这几项都回旧值。
   */
  envSat: num('renvsat', SHADE_NEW ? 0.15 : 1), envGloss: num('renvgloss', 1),
  /**
   * 夜里（B274）：曝光加多少（夜里画面 ×(1 + 它)，旧 0.8，B125）、夜里天光的倍数（旧 1，LOOKS.night skyI 1.9 照乘）。
   * （夜里天光 B274 定 0.4，B276 ⑥ 改 0.7：0.4 时城门洞、三清殿屋面和暗墙压成死黑，night-gate 画面 59% 的像素亮度不到 4%。）
   * `?rnexp`、`?rnsky`；灯光的匀底在 lampLight.ts `LAMP_KNOB.scatter`（`?rscatter`）。
   */
  nightExp: num('rnexp', NIGHT_NEW ? 0.4 : 0.8), nightSky: num('rnsky', NIGHT_NEW ? 0.7 : 1),
  /** 夜里环境贴图（夜空和地面烤的光）的倍数、月光（夜里的太阳灯）的倍数，旧都是 1（`?rnenv`、`?rnmoon`）。 */
  nightEnv: num('rnenv', NIGHT_NEW ? 0.5 : 1), nightMoon: num('rnmoon', NIGHT_NEW ? 0.6 : 1),
  /** 空气：贴地每米的浓度、往上变淡的高度（m）、最多盖掉多少。 */
  airK: num('rair', HAZE_NEW ? 0.0007 : 0.0027), airH: num('rairh', 60), airMax: num('rairmax', 0.72),
  /** 成像：饱和度、曝光倍数。 */
  sat: num('rsat', 0.86), exposure: num('rexp', 0.98),
  /** 接触阴影：环境遮蔽的强度和半径（m）。 */
  ao: num('rao', 1.1), aoRadius: num('raor', 1.5),
  /** 阴影：半影随遮挡物距离变宽的系数、半影最宽（m）。 */
  shadowK: num('rshk', 0.028), shadowMax: num('rshmax', 0.55),
  /** 阴影边：7 个搜索点里挡住几个起开始并到全黑（?rshedgek；7 等于旧的硬跳变）。 */
  shadowEdge: num('rshedgek', 5),
  /** 阴影边：从全亮进影子的那一段（搜索点个数，?rshedgein，从它的四分之一到它；0 等于旧的硬跳变）。细东西的影子不被冲淡。 */
  shadowIn: num('rshedgein', 1),
  /** 材质：底色饱和度、斑驳的幅度。 */
  albedoSat: num('rasat', 0.82), mottle: num('rmottle', 0.2),
  /** 店招降饱和和做旧的强度（signWear.ts）：0 关，1 默认，可以调大调小。 */
  sign: num('rsign', 1),
};

/** Patches three's shader chunks; call once before any material compiles (after installCascades). */
export function installReal(): void {
  if (!REAL) return;
  softShadows();
  shadeFill();
  cloudShadows();
  // (?rmottle=0&rasat=1 leaves the base colours alone: for measuring what the mottle costs.)
  if (REAL_LAYERS >= 2 && !(KNOB.mottle === 0 && KNOB.albedoSat === 1)) worn();
}

function softShadows(): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const head = 'float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
  const vsm = '#elif defined( SHADOWMAP_TYPE_VSM )';
  if (!chunk.includes(head) || !chunk.includes(vsm)) throw new Error('realLook: three.js shadowmap_pars_fragment has changed');
  // shadowRadius < 0 carries the map's scale (softRadius): the whole part the depth span in metres, the fraction the
  // half width in km. The penumbra widens with the blocker's distance: the point is moved 1.5, 5 and 14 m towards
  // the sun and looked up again; still shaded means the blocker is that far off.
  const soft = `
		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			if ( shadowRadius >= 0.0 ) return getShadowHard( shadowMap, shadowMapSize, shadowIntensity, shadowBias, shadowRadius, shadowCoord );
			float code = -shadowRadius;
			float zPerM = 1.0 / floor( code );
			float uvPerM = 0.5 / ( fract( code ) * 1000.0 );
			shadowCoord.xyz /= shadowCoord.w;
			shadowCoord.z += shadowBias;
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			if ( !inFrustum || shadowCoord.z > 1.0 ) return 1.0;
			// (The disc turned the same way for every pixel: turned by a per-pixel noise the penumbra came out as a stipple
			// of dots, which no antialiasing takes away; twenty taps are enough for it not to band.)
			float phi = 0.0;
			// (The search reaches as far as the widest penumbra, or the penumbra would stop short at the search's edge.)
			float searchUV = ${Math.max(0.35, KNOB.shadowMax).toFixed(3)} * uvPerM;
			// (The pixel's own centre is the seventh tap: the ring's nearest is 0.16 m off, so the shadow of a railing, a
			// downpipe or a lamp post, narrower than that, was never found and the pixel passed as lit.)
			vec2 taps[ 7 ];
			float any = 0.0;
			for ( int i = 0; i < 6; i ++ ) {
				taps[ i ] = shadowCoord.xy + vogelDiskSample( i, 6, phi ) * searchUV;
				any += 1.0 - texture( shadowMap, vec3( taps[ i ], shadowCoord.z ) );
			}
			taps[ 6 ] = shadowCoord.xy;
			any += 1.0 - texture( shadowMap, vec3( taps[ 6 ], shadowCoord.z ) );
			if ( any < 0.01 ) return 1.0;
			if ( any > 6.99 ) return 1.0 - shadowIntensity;
			float f1 = 0.0, f2 = 0.0, f3 = 0.0;
			for ( int i = 0; i < 7; i ++ ) {
				f1 += 1.0 - texture( shadowMap, vec3( taps[ i ], shadowCoord.z - 1.5 * zPerM ) );
				f2 += 1.0 - texture( shadowMap, vec3( taps[ i ], shadowCoord.z - 5.0 * zPerM ) );
				f3 += 1.0 - texture( shadowMap, vec3( taps[ i ], shadowCoord.z - 14.0 * zPerM ) );
			}
			f1 /= any; f2 /= any; f3 /= any;
			float dist = 0.6 + f1 * 2.4 + f2 * 6.0 + f3 * 12.0;
			float halfM = clamp( dist * ${KNOB.shadowK.toFixed(4)}, 0.75 / ( shadowMapSize.x * uvPerM ), ${KNOB.shadowMax.toFixed(3)} );
			float radius = halfM * uvPerM;
			float shadow = 0.0;
			for ( int i = 0; i < 20; i ++ ) shadow += texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( i, 20, phi + 1.3 ) * radius, shadowCoord.z ) );
			${SHADOW_EDGE === 1 ? `// (The two ways out above made continuous, ISSUES B270: where the last of the seven search taps came into shade the
			// result jumped from the twenty taps' average to full shade along the map's texel grid, square steps and hard dark
			// islands inside a wide penumbra; now it eases to full shade as the last taps go in, and from full light as the first do.)
			// (Two edges of their own, B270 第二轮: the way in from full light shared the way out's width at first, 0 → 2 taps,
			// and the shadow of a railing, a post or a leg, found by the middle tap alone (any ≈ 1), came out at two thirds of
			// its depth. The way in is from a quarter of ?rshedgein taps to all of it now: a railing's shadow, any ≈ 1, at its
			// full depth, and below a quarter of a tap nothing (0 → 0.3 at first: the ground's own faint acne along the map's
			// texel rows, any of a few hundredths, came through as thin dark lines across 人民路).)
			shadow = shadow / 20.0 * ${KNOB.shadowEdge < 6.99 ? `( 1.0 - smoothstep( ${KNOB.shadowEdge.toFixed(2)}, 7.0, any ) )` : '( any > 6.99 ? 0.0 : 1.0 )'};
			shadow = mix( 1.0, shadow, ${KNOB.shadowIn > 0.01 ? `smoothstep( ${(KNOB.shadowIn * 0.25).toFixed(2)}, ${KNOB.shadowIn.toFixed(2)}, any )` : '1.0'} );
			return mix( 1.0, shadow, shadowIntensity );` : 'return mix( 1.0, shadow / 20.0, shadowIntensity );'}
		}

	`;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk
    .replace(head, head.replace('getShadow(', 'getShadowHard('))
    .replace(vsm, soft + vsm);
}

/**
 * The environment map's two shares apart (KNOB.envSat, envGloss): what it gives as diffuse light loses most of its
 * blue (the shade under a clear sky is a cool grey, B/R about 1.1–1.3 in a photograph, not the zenith's own blue),
 * and what glossy things mirror of it (glass, car paint: roughness under 0.3) is stronger; rough surfaces as before.
 */
function shadeFill(): void {
  if (KNOB.envSat === 1 && KNOB.envGloss === 1 && KNOB.env === 0.4) return;
  const chunk = THREE.ShaderChunk.envmap_physical_pars_fragment;
  const diffuse = 'return PI * envMapColor.rgb * envMapIntensity;', mirror = 'return envMapColor.rgb * envMapIntensity;';
  if (!chunk.includes(diffuse) || !chunk.includes(mirror)) throw new Error('realLook: three.js envmap_physical_pars_fragment has changed');
  THREE.ShaderChunk.envmap_physical_pars_fragment = chunk
    .replace(diffuse, `return PI * mix( vec3( dot( envMapColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), envMapColor.rgb, ${KNOB.envSat.toFixed(3)} ) * envMapIntensity;`)
    .replace(mirror, `#ifdef REAL_ENV_GLOSS_KEEP
				return envMapColor.rgb * envMapIntensity * ${(0.4 / Math.max(KNOB.env, 0.01)).toFixed(3)};
			#else
				return envMapColor.rgb * envMapIntensity * mix( ${KNOB.envGloss.toFixed(3)}, 1.0, smoothstep( 0.12, 0.38, roughness ) );
			#endif`);
}

/**
 * Cloud shadows on the ground (ISSUES B274): the small clouds of a clear day pass between the sun and the town, and the
 * sun's light (directional lights only: the sky light and the lamps as they were) drops under them. A layer of noise
 * 1200 m up, seen along the sun from each point, drifting with the wind (main.ts moves `CLOUD_SHADE`). `?rcloudsh=0`:
 * none (a constant in the shader, so no program is compiled for it); in a page `CLOUD_SHADE.on` turns it off for timing.
 * The uniforms go into three's own lit materials (ShaderLib) by reference (a Float32Array is passed on uncloned), so every
 * material shares them; a ShaderMaterial that pulls in the lights chunk without them gets zeros, which is no shade.
 */
export const CLOUD_SHADE_ON = params.get('rcloudsh') !== '0';
export const CLOUD_SHADE = {
  /** x, y: the layer's offset (m); z: 1 / the size of a cloud (m); w: how much of the sun a cloud takes (0 none). */
  a: new Float32Array([0, 0, 1 / num('rcloudshm', 300), 0]),
  /** x, z of the sun's direction over its height (to carry a point up to the layer); z: where the noise starts (coverage), w unused. */
  b: new Float32Array([0, 0, 0.62, 0]),
  /** Off: the shade to 0 in a page (main.ts writes `a[3]` from this each frame). */
  on: true,
  /** How dark under a cloud (?rcloudshk: 0.7 of the sun gone, a thin cumulus), where the noise starts (?rcloudshat, lower more cloud).
   * (B276 ②: 0.78, 0.56 and 520 m clouds (?rcloudshm) until then: some 23% of the town under a cloud at once, each shadow
   * a third of a mile across, so a street view was either all sun or all shade and six day shots in sixteen read as an
   * overcast day. Now about 11% under cloud (0.64, 300 m), a shadow a couple of hundred metres across that passes.) */
  k: num('rcloudshk', 0.7), at: num('rcloudshat', 0.64),
};
function cloudShadows(): void {
  if (!CLOUD_SHADE_ON) return;
  const pars = THREE.ShaderChunk.lights_pars_begin, begin = THREE.ShaderChunk.lights_fragment_begin;
  const at = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', line = 'getDirectionalLightInfo( directionalLight, directLight );';
  if (!begin.includes(at) || !begin.includes(line)) throw new Error('realLook: three.js lights_fragment_begin has changed (cloud shadows)');
  THREE.ShaderChunk.lights_pars_begin = pars + `
uniform vec4 uRealCloudA;
uniform vec4 uRealCloudB;
float realCloudHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float realCloudNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( realCloudHash( i ), realCloudHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( realCloudHash( i + vec2( 0.0, 1.0 ) ), realCloudHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
}
float realCloudShade( vec3 viewPos ) {
	if ( uRealCloudA.w <= 0.0 ) return 1.0;
	vec3 w = cameraPosition + viewPos * mat3( viewMatrix );
	// (Map x, y: the scene's x and -z. Carried along the sun up to the layer 1200 m over the town.)
	vec2 q = ( vec2( w.x, - w.z ) + uRealCloudB.xy * ( 1200.0 - w.y ) + uRealCloudA.xy ) * uRealCloudA.z;
	float n = realCloudNoise( q ) * 0.62 + realCloudNoise( q * 2.3 + 5.1 ) * 0.28 + realCloudNoise( q * 5.7 + 1.7 ) * 0.1;
	return 1.0 - uRealCloudA.w * smoothstep( uRealCloudB.z, uRealCloudB.z + 0.12, n );
}
`;
  THREE.ShaderChunk.lights_fragment_begin = begin.replace(at, `float realCloud = realCloudShade( geometryPosition );\n${at}`)
    .replace(line, `${line}\n\t\tdirectLight.color *= realCloud;`);
  for (const k of ['lambert', 'phong', 'standard', 'physical', 'toon'] as const) {
    const lib = THREE.ShaderLib[k] as { uniforms: Record<string, THREE.IUniform> };
    lib.uniforms.uRealCloudA = { value: CLOUD_SHADE.a };
    lib.uniforms.uRealCloudB = { value: CLOUD_SHADE.b };
  }
}

/** Every lit surface's base colour: a little saturation out, and a mottle by world position (3 m and 14 m patches). */
function worn(): void {
  const f = (v: number) => v.toFixed(4);
  THREE.ShaderChunk.color_pars_fragment += `
	#if defined( STANDARD ) || defined( LAMBERT )
		#ifdef BOAT_LOCAL_WEAR
			varying vec3 vBoatPosition;
		#endif
		float realHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
		float realNoise( vec2 p ) {
			vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
			return mix( mix( realHash( i ), realHash( i + vec2( 1.0, 0.0 ) ), u.x ), mix( realHash( i + vec2( 0.0, 1.0 ) ), realHash( i + vec2( 1.0, 1.0 ) ), u.x ), u.y );
		}
	#endif
	`;
  THREE.ShaderChunk.color_fragment += `
	#if defined( STANDARD ) || defined( LAMBERT )
	{
		float realL = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		diffuseColor.rgb = mix( vec3( realL ), diffuseColor.rgb, ${f(KNOB.albedoSat)} );
		#ifndef USE_SKINNING
			// (World position from the view position; glossy things, car paint and glass, keep an even colour.)
			#ifdef BOAT_LOCAL_WEAR
				vec3 realW = vBoatPosition;
			#else
				vec3 realW = cameraPosition + ( - vViewPosition ) * mat3( viewMatrix );
			#endif
			vec2 realP = realW.xz + realW.y * vec2( 0.31, 0.17 );
			float realN = realNoise( realP * 0.33 ) * 0.4 + realNoise( realP * 0.071 ) * 0.4 + realNoise( realP * 1.7 ) * 0.2;
			#ifdef STANDARD
				float realK = smoothstep( 0.45, 0.7, roughness );
			#else
				float realK = 1.0;
			#endif
			diffuseColor.rgb *= 1.0 + ${f(KNOB.mottle)} * realK * ( realN - 0.5 ) * 2.0;
		#endif
	}
	#endif
	`;
}

/** shadow.radius for a light under the soft lookup: its depth span (m) and half width (m) coded in. */
export function softRadius(light: THREE.DirectionalLight): number {
  const c = light.shadow.camera;
  return -(Math.round(c.far - c.near) + c.right / 1000);
}

const COOL_SKY = new THREE.Color('#bac6da'), WARM_GROUND = new THREE.Color('#d9c6a6'), WARM_SUN = new THREE.Color('#ffd9a8');
// (Brighter than white can be written: the sky is the brightest thing in a photograph bar the sun.)
const PALE_TOP = new THREE.Color('#3f96ff').multiplyScalar(1.45), PALE_HORIZON = new THREE.Color('#efe9dc').multiplyScalar(1.3), PALE_AIR = new THREE.Color('#bccbdc');

/** How much the environment map lights (main.ts multiplies its own by this). */
export const realEnv = (): number => (REAL ? KNOB.env : 1);

/**
 * After the clock's light is set: by day in sun, the sun stronger against the sky, the shade filled blue, the sky
 * pale with a near-white horizon, the haze pale.
 */
export function realLight(sun: THREE.DirectionalLight, sky: THREE.HemisphereLight, top: THREE.Color, horizon: THREE.Color, fog: THREE.Color, night: number, cloud: number): void {
  if (!REAL) return;
  const w = (1 - night) * (1 - 0.75 * cloud);
  if (w <= 0) return;
  sky.color.lerp(COOL_SKY, 0.7 * w);
  // (The sunlit ground's light back up: without it the undersides of crowns and the trunks' far sides went dead black.)
  sky.groundColor.lerp(WARM_GROUND, 0.85 * w);
  sky.intensity *= THREE.MathUtils.lerp(1, KNOB.sky, w);
  sun.color.lerp(WARM_SUN, 0.55 * w);
  sun.intensity *= THREE.MathUtils.lerp(1, KNOB.sun, w);
  // The shade is the sky's to fill (the lookup's own floor would grey it evenly).
  // (Not under cloud: an overcast day casts no shadows, and at `w` this had left them at 0.3, check `weather`.)
  sun.shadow.intensity = THREE.MathUtils.lerp(sun.shadow.intensity, 1, w * (1 - cloud));
  top.lerp(PALE_TOP, 0.9 * w);
  horizon.lerp(PALE_HORIZON, 0.9 * w);
  fog.lerp(PALE_AIR, 0.8 * w);
}

/**
 * The leaves under ?real=1 (layer 3; props.ts leafMaterial calls it last): the crown's greens pulled down to a dark
 * olive, the shade inside the crown deeper, and each half metre of leaf a little lighter or darker than the next,
 * so a crown reads as leaves in light and shade, not as a pale ball.
 */
export function realLeaf(shader: { fragmentShader: string }): void {
  if (REAL_LAYERS < 3) return;
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
	{
		vec3 leafW = cameraPosition + ( - vViewPosition ) * mat3( viewMatrix );
		float leafN = realNoise( leafW.xz * 2.3 + leafW.y * 1.9 ) * 0.6 + realNoise( leafW.xz * 7.0 + leafW.y * 5.0 ) * 0.4;
		#ifdef USE_COLOR
			diffuseColor.rgb *= mix( 0.55, 1.0, smoothstep( 0.42, 0.9, vColor.r ) );
		#endif
		// (Only the greens go olive: the gold ginkgos and red maples keep their colour.)
		float leafGreen = smoothstep( 0.0, 0.06, diffuseColor.g - diffuseColor.r );
		diffuseColor.rgb *= mix( vec3( 0.85 ), vec3( 0.92, 0.84, 0.62 ), leafGreen ) * ( 0.5 + 0.7 * leafN );
	}`);
}
