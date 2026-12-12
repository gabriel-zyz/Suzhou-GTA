import * as T from 'three';

// Packed, tileable surface detail. The channels carry fine scuffs, brushed
// finish and the broader marks left by wiping, independently of the base paint.
let detail: T.DataTexture | undefined;
export function finishMaps() {
  if (detail) return detail;
  const n = 512,
    bytes = new Uint8Array(n * n * 4);
  let seed = 259;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const blend = (a: number, b: number, f: number) => a + (b - a) * f * f * (3 - 2 * f);
  function cloud(size: number) {
    const values = Float32Array.from({ length: size * size }, random);
    const sample = (i: number, j: number) => values[(j % size) * size + (i % size)];
    return (x: number, y: number) => {
      const u = (x * size) / n,
        v = (y * size) / n,
        i = Math.floor(u),
        j = Math.floor(v);
      return blend(
        blend(sample(i, j), sample(i + 1, j), u - i),
        blend(sample(i, j + 1), sample(i + 1, j + 1), u - i),
        v - j,
      );
    };
  }
  const a = cloud(8),
    b = cloud(32),
    c = cloud(128);
  for (let y = 0; y < n; y++) {
    const brush = random() * 47;
    for (let x = 0; x < n; x++) {
      const index = (y * n + x) * 4;
      const wipe = a(x, y) * 0.58 + b(x, y) * 0.26 + c(x, y) * 0.16;
      bytes[index] = 251 - random() * 7 - (1 - wipe) * 8;
      bytes[index + 1] = 119 + brush + wipe * 71 + random() * 37;
      bytes[index + 2] = wipe * 243;
      bytes[index + 3] = 255;
    }
  }
  for (let j = 0; j < 330; j++) {
    let x = random() * n,
      y = random() * n;
    const length = 3 + random() ** 3 * 46,
      angle = random() * Math.PI;
    for (let i = 0; i < length; i++) {
      const index = 4 * ((Math.floor(y + n) % n) * n + (Math.floor(x + n) % n));
      bytes[index] -= random() * 18;
      bytes[index + 1] = 245;
      x += Math.cos(angle);
      y += Math.sin(angle);
    }
  }
  const map = new T.DataTexture(bytes, n, n, T.RGBAFormat);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return (detail = map);
}

export function coat(mat: T.MeshStandardMaterial, map: T.Texture, amount: number) {
  mat.roughnessMap = map;
  mat.roughness *= 1.28;
  mat.customProgramCacheKey = () => 'metro-coat-' + amount;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      vec3 surfaceDetail = texture2D(roughnessMap,vRoughnessMapUv).rgb;
      diffuseColor.rgb*=mix(1.,surfaceDetail.r,${amount.toFixed(3)});
      roughnessFactor=clamp(roughnessFactor+(surfaceDetail.b-.5)*.13,.06,1.);
    `,
    );
  };
}

// Cycles maps use section-local metres, so a moving train never slides through
// its own lighting. Keep the instantaneous specular and moving lights from Three.
export function irradiance(
  material: T.MeshStandardMaterial,
  section: 'car-floor' | 'car-wall' | 'platform-floor' | `hall-${string}`,
) {
  const map = new T.TextureLoader().load('/textures/metro/' + section + '.png');
  const hall = section.startsWith('hall-');
  if (hall) {
    material.userData.roomOwned = true;
    material.addEventListener('dispose', () => map.dispose());
  }
  map.wrapS = hall ? T.ClampToEdgeWrapping : T.RepeatWrapping;
  map.anisotropy = 8;
  const coordinates = hall
    ? 'vec2(sectionPoint.x/28.+.5,(42.-sectionPoint.z)/20.)'
    : section === 'platform-floor'
      ? // The bake predates the island: only its half by the doors is free of
        // the old wall fittings. Both aisles take that half, mirrored.
        'vec2(sectionPoint.x*.1+.5,(3.5+abs(sectionPoint.z-6.1))/8.)'
      : section === 'car-wall'
        ? 'vec2(sectionPoint.x*.2,sectionPoint.y/2.1)'
        : 'vec2(sectionPoint.x*.2,(1.41-sectionPoint.z)/2.82)';
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey();
  material.customProgramCacheKey = () => previousKey + (hall ? 'hall' : section);
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.sectionLight = { value: map };
    shader.vertexShader =
      'varying vec3 sectionPoint;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      sectionPoint = (instanceMatrix*vec4(position,1.)).xyz;
    `,
      );
    shader.fragmentShader =
      'varying vec3 sectionPoint; uniform sampler2D sectionLight;\n' +
      shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `
      #include <lights_fragment_end>
      vec3 irradianceFactor=texture2D(sectionLight,${coordinates}).rgb * ${hall ? '2.36' : section === 'platform-floor' ? '2.65' : section === 'car-wall' ? '2.8' : '2.26'};
      float influence = ${section === 'car-wall' ? '(abs(sectionPoint.z)<1.415?.76:0.)' : '.92'};
      reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,irradianceFactor*material.diffuseColor*.49,influence);
      reflectedLight.directDiffuse*=mix(vec3(1.),irradianceFactor*.53+.14,influence);
      reflectedLight.indirectSpecular*=mix(vec3(1.),clamp(irradianceFactor+.15,.1,1.),influence);
    `,
      );
  };
}
