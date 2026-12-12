import * as T from 'three';
import { NIGHT } from './night';
import type { StationLayout } from './stationLayout';
import { STATION_Y } from './surfaceLevels';
import plan from './railway.json';

const roomLayer = 6;
const target = new T.WebGLRenderTarget(1, 1, {
  type: T.HalfFloatType,
  generateMipmaps: true,
  minFilter: T.LinearMipmapLinearFilter,
});
const enabled = { value: 0 },
  level = { value: 0 };
const matrix = new T.Matrix4(),
  flip = new T.Matrix4().makeScale(1, -1, 1),
  right = new T.Matrix4().makeScale(-1, 1, 1);
const mirror = new T.PerspectiveCamera();
const clip = [new T.Plane(new T.Vector3(0, 1, 0))];
const resolution = new T.Vector2();
const bakes = new Map<string, T.Texture>();
const origin = new T.Vector4();
export function placeRailLighting(layout: StationLayout) {
  const { ox, oy, ux, uy } = layout.frame;
  origin.set(ox, oy, ux, uy);
}
const texture = (name: string) => {
  if (!bakes.has(name)) {
    const m = new T.TextureLoader().load(import.meta.env.BASE_URL + 'textures/metro/rail-' + name + '.webp');
    m.anisotropy = 4;
    bakes.set(name, m);
  }
  return bakes.get(name)!;
};

// Rail meshes keep UVs in metres even after meshopt quantisation. The glTF
// exporter has already put the origin at the upper left, so undo its V flip.
export function railSurface(m: T.MeshStandardMaterial, name: string, below: boolean) {
  const floor = name === 'Floor',
    previous = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + '-rail-' + name + (below ? '-b1' : '');
  if (['Sky', 'Light', 'LED'].includes(name)) return;
  // Cycles diffuse irradiance. The UV1 gutter at zero marks small hardware
  // and instanced parts that retain the analytic room illumination.
  if (
    ['Pearl', 'Quartz', 'Tile', 'Basalt', 'Cedar', 'Spar', 'Steel', 'Shade', 'Roof', 'Rail', 'Chrome', 'Lacquer'].includes(
      name,
    )
  ) {
    m.lightMap = texture('walls');
    m.lightMap.channel = 1;
    m.lightMapIntensity = 0;
  }
  m.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.szOrigin = { value: origin };
    const vert = below ? '' : 'varying vec4 szProjected;uniform mat4 szView;';
    Object.assign(shader.uniforms, {
      szView: { value: matrix },
      szEnabled: enabled,
      szLevel: level,
      szMap: { value: target.texture },
      szNight: NIGHT,
    });
    if (floor) {
      if (below) shader.uniforms.szArrival = { value: texture('arrivals') };
      else Object.assign(shader.uniforms, { szLobby: { value: texture('lobby') }, szHall: { value: texture('waiting') } });
    }
    shader.vertexShader =
      vert +
      'varying vec2 szUv;varying vec3 szPoint;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
      #include <project_vertex>
      vec4 szv=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        szv=instanceMatrix*szv;
      #endif
      szPoint=(modelMatrix*szv).xyz;
      szUv=vec2(uv.x,1.-uv.y);
      ${below ? '' : 'szProjected=szView*vec4(szPoint,1.);'}
    `,
      );
    shader.fragmentShader =
      `
      varying vec2 szUv;varying vec3 szPoint;
      uniform float szNight;
      uniform vec4 szOrigin;
      float slabJoint(vec2 uv,float w) {
        vec2 tile=abs(fract(uv+.5)-.5);
        vec2 px=max(vec2(.00001),fwidth(uv));
        vec2 strength=(1.-smoothstep(vec2(w)-.3*px,vec2(w)+.63*px,tile))*clamp(vec2(w)*2.8/px,0.,1.);
        return max(strength.x,strength.y);
      }
      ${
        below
          ? 'uniform sampler2D szArrival;'
          : `varying vec4 szProjected;
      uniform float szLevel,szEnabled;uniform sampler2D szMap,szLobby,szHall;`
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
      #include <map_fragment>
      vec2 szShift=vec2(szPoint.x,-szPoint.z)-szOrigin.xy;
      vec2 szLocal=vec2(dot(szOrigin.zw,szShift),dot(vec2(-szOrigin.w,szOrigin.z),szShift));
      ${
        floor
          ? `
        float polish=dot(diffuseColor.rgb,vec3(.29,.59,.12));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(polish),.79);
        vec2 slab=szUv/vec2(.9,.9);
        float row=fract(dot(floor(slab),vec2(.131617,.618031)));
        diffuseColor.rgb*=vec3(.986,.998,1.)*(.966+.048*row)*(1.-.54*slabJoint(slab,.00175));
      `
          : ''
      }
      ${
        ['Quartz', 'Pearl', 'Tile', 'Basalt'].includes(name)
          ? `
        vec2 facing=szUv/vec2(${name === 'Pearl' ? '1.8,.928' : '.912,.613'});
        diffuseColor.rgb*=1.-.4*slabJoint(facing,.0022);
        float vein=sin(1.37*szUv.y+sin(szUv.x*.953)+sin(szUv.y*4.1)*.28+szUv.x*.683);
        diffuseColor.rgb*=.986+.014*vein;
      `
          : ''
      }
      ${
        ['Cedar', 'Spar'].includes(name)
          ? `
        vec2 grain=szUv;
        float rings=sin(148.*grain.x+sin(4.3*grain.y+sin(grain.x*1.7))*.85);
        diffuseColor.rgb*=vec3(1.04,.984,.941)*(.957+.054*rings*(1.-smoothstep(.007,.034,fwidth(grain.x))));
      `
          : ''
      }
    `,
        )
        .replace(
          '#include <lights_fragment_end>',
          `
      #include <lights_fragment_end>
      float szH=szPoint.y;
      ${
        floor
          ? `
        ${
          below
            ? 'vec3 lux=texture2D(szArrival,vec2((abs(szUv.x)-30.)/36.,(szUv.y+52.)/40.)).rgb;'
            : `float nearEnd=min(szUv.y-62.,238.-szUv.y);
        vec3 lux=nearEnd<30.?texture2D(szLobby,vec2(szUv.x/60.+.5,nearEnd/26.)).rgb:
             texture2D(szHall,vec2(szUv.x/96.+.5,(szUv.y-106.)/88.)).rgb;`
        }
        lux=clamp(mix(lux,vec3(dot(lux,vec3(.21,.71,.08))),.67),vec3(.027),vec3(1.));
        float skylight=1.-smoothstep(6.,26.,abs(szUv.x));
        float daytime=${below ? '0.' : '(1.-szNight)'};
        reflectedLight.indirectDiffuse=material.diffuseColor*lux*${below ? '1.11' : '(.61+.37*daytime+.19*daytime*skylight)'};
        reflectedLight.directDiffuse*=min(vec3(.72),.135+lux*.89);
        reflectedLight.indirectSpecular*=lux*.74;
        totalEmissiveRadiance*=.09;
        ${
          below
            ? ''
            : `
        if(szEnabled>.5&&abs(szPoint.y-szLevel)<.025&&szProjected.w>0.) {
          vec2 q=.5+.5*szProjected.xy/szProjected.w;
          float tilt=clamp(abs(dot(normal,geometryViewDir)),.0,1.);
          vec2 warp=vec2(normal.x,normal.z)*.0027;
          vec3 reflected=textureLod(szMap,q+warp,1.07+roughnessFactor*3.2).rgb;
          float fresnel=.135+.48*pow(1.-tilt,3.);
          reflectedLight.indirectSpecular+=min(reflected,vec3(3.1))*fresnel*smoothstep(.04,.29,lux.g);
          reflectedLight.indirectDiffuse*=1.-fresnel*.37;
        }`
        }
      `
          : `
        float foot=${below ? '12.' : '(szH>9.64?9.7:1.)'};
        float edge=smoothstep(0.,1.34,abs(szH-foot));
        float grazing=.87+.13*sin(szPoint.x*.32+szPoint.z*.79);
        float top=smoothstep(1.,11.,szH-foot);
        reflectedLight.indirectDiffuse*=(.62+.38*edge);
        reflectedLight.indirectDiffuse+=material.diffuseColor*vec3(1.04,.996,.93)*grazing*(.44+.24*top)*(.42+.58*edge);
        #ifdef USE_LIGHTMAP
        if(vLightMapUv.x>.001) {
          vec2 coord=vec2(vLightMapUv.x,1.-vLightMapUv.y);
          // Stay inside each chart when viewing the soffits from far away.
          float lod=clamp(log2(max(.001,length(fwidth(coord)*3072.)))-.59,0.,1.25);
          vec3 rad=textureLod(lightMap,coord,lod).rgb;
          rad=4.*rad*rad;
          float Y=dot(rad,vec3(.21,.715,.075));
          rad=mix(rad,vec3(Y),.42);
          vec3 lit=rad*2.8/(1.+1.43*Y);
          float falloff=1.-szNight*${below ? '.045' : '.39'};
          reflectedLight.indirectDiffuse=reflectedLight.indirectDiffuse*.16+
            material.diffuseColor*(vec3(.065,.071,.078)+lit*falloff)*(.7+.3*edge);
          reflectedLight.directDiffuse*=.21+.79*smoothstep(.02,.88,Y);
          reflectedLight.indirectSpecular*=.39+.61*smoothstep(.005,.66,Y);
          totalEmissiveRadiance*=.16;
        }
        #endif
        ${
          below
            ? ''
            : `
        float indoors=smoothstep(58.,68.,szLocal.y)*(1.-smoothstep(233.,242.,szLocal.y));
        float aisle=1.-smoothstep(9.,31.,abs(szLocal.x));
        float rooftop=smoothstep(17.6,21.,szH);
        reflectedLight.indirectDiffuse*=mix(1.,.76+.21*aisle,indoors)*(1.-.38*rooftop*(1.-aisle));
        reflectedLight.directDiffuse*=1.-.57*indoors;
        ${
          name === 'Glass' || name === 'Frit'
            ? `
          float glimmer=pow(1.-abs(dot(normal,geometryViewDir)),2.);
          vec3 ray=inverseTransformDirection(reflect(-geometryViewDir,normal),viewMatrix);
          vec3 sky=mix(vec3(.089,.103,.109),vec3(.48,.62,.81),smoothstep(-.07,.32,ray.y));
          reflectedLight.indirectDiffuse*=.52;
          reflectedLight.indirectSpecular+=sky*(.16+glimmer*.53)*(1.-szNight*.91);
        `
            : ''
        }`
        }
      `
      }
    `,
        );
  };
}

export function reflectInRail(root: T.Object3D) {
  root.traverse((o) => {
    if (!o.name.endsWith('_Floor')) o.layers.enable(roomLayer);
  });
}

// The door glass, upstairs seats and their reflections first appear as
// the player walks through Entrance 4. A compile alone still leaves buffer
// uploads and driver setup for that frame. Draw only the room layer on
// the loader's small target in both clip states, even if the player will
// reach the station by train. One seat or tread per batch is enough.
export function prepareRailway(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  building: T.Group,
  figures: T.Group,
) {
  if (!building.parent?.visible) return;
  const planes = renderer.clippingPlanes;
  const shadows = renderer.shadowMap.needsUpdate;
  const hidden: T.Object3D[] = [];
  const culled: T.Mesh[] = [];
  const counts = new Map<T.InstancedMesh, number>();
  try {
    for (const o of scene.children) if (o instanceof T.Light) o.layers.enable(roomLayer);
    mirror.layers.set(roomLayer);
    renderer.shadowMap.needsUpdate = false;
    building.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
      if (o instanceof T.Mesh && o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      if (o instanceof T.InstancedMesh && o.count > 1) {
        counts.set(o, o.count);
        o.count = 1;
      }
    });
    for (const clipping of [planes, clip]) {
      renderer.clippingPlanes = clipping;
      renderer.compile(figures, mirror, scene);
      renderer.render(scene, mirror);
    }
  } finally {
    for (const [o, count] of counts) o.count = count;
    for (const o of culled) o.frustumCulled = true;
    for (const o of hidden) o.visible = false;
    renderer.shadowMap.needsUpdate = shadows;
    renderer.clippingPlanes = planes;
  }
}

export function railReflection(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  cam: T.PerspectiveCamera,
  layout: StationLayout | null,
  skip: boolean,
) {
  enabled.value = 0;
  if (!layout || skip) return;
  const [u, v] = layout.frame.uv(cam.position.x, -cam.position.z);
  if (Math.abs(u) > plan.halfWaiting + 6 || v < plan.front - 9 || v > plan.back + 1) return;
  const y = STATION_Y.plaza + (cam.position.y > 9.94 ? plan.rise : 0);
  if (cam.position.y < y + 0.05) return;
  level.value = y;
  for (const o of scene.children) if (o instanceof T.Light) o.layers.enable(roomLayer);
  renderer.getDrawingBufferSize(resolution);
  const w = Math.min(800, Math.round(resolution.x * 0.55));
  target.setSize(w, Math.round((w * resolution.y) / resolution.x));
  mirror.matrixAutoUpdate = false;
  mirror.layers.set(roomLayer);
  cam.updateMatrixWorld();
  flip.elements[13] = 2 * y;
  mirror.matrix.copy(flip).multiply(cam.matrixWorld).multiply(right);
  mirror.projectionMatrix.copy(cam.projectionMatrix);
  mirror.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
  mirror.matrixWorldNeedsUpdate = true;
  mirror.updateMatrixWorld(true);
  matrix.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
  const old = renderer.getRenderTarget(),
    planes = renderer.clippingPlanes;
  clip[0].constant = -y - 0.046;
  try {
    renderer.clippingPlanes = clip;
    renderer.setRenderTarget(target);
    renderer.render(scene, mirror);
    enabled.value = 1;
  } finally {
    renderer.clippingPlanes = planes;
    renderer.setRenderTarget(old);
  }
}
