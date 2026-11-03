import * as THREE from 'three';

// Two cascades of sun shadow (ISSUES B102, after GTA5's cascaded shadow maps): besides the sun's own map, which
// covers the street some 90 m round the player, a second directional light that gives no light at all carries a
// second shadow map over the 50 m round the camera (a texel of 2.4 cm instead of 6-9). three.js looks each light's
// shadow up for that light only, so the chunk that lights a fragment is patched once here, for every material:
// the sun (light 0) reads the near map (light 1's) wherever it covers, blended into its own over the near map's
// last tenth, and the near light itself is left alone (black anyway). On the low tier shadows are off and none of
// this compiles in.

const FAR_LOOKUP = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';

const CASCADED = `#if ( NUM_DIR_LIGHT_SHADOWS > 1 ) && ( UNROLLED_LOOP_INDEX == 0 )
		{
			vec3 nearCoord = vDirectionalShadowCoord[ 1 ].xyz / vDirectionalShadowCoord[ 1 ].w;
			float nearEdge = max( abs( nearCoord.x - 0.5 ), abs( nearCoord.y - 0.5 ) );
			float nearK = ( nearCoord.z > 0.0 && nearCoord.z < 1.0 ) ? 1.0 - smoothstep( 0.43, 0.49, nearEdge ) : 0.0;
			float cascadeShadow = 1.0;
			if ( nearK < 1.0 ) cascadeShadow = getShadow( directionalShadowMap[ 0 ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
			if ( nearK > 0.0 ) {
				DirectionalLightShadow nearShadow = directionalLightShadows[ 1 ];
				cascadeShadow = mix( cascadeShadow, getShadow( directionalShadowMap[ 1 ], nearShadow.shadowMapSize, directionalLightShadow.shadowIntensity, nearShadow.shadowBias, nearShadow.shadowRadius, vDirectionalShadowCoord[ 1 ] ), nearK );
			}
			directLight.color *= ( directLight.visible && receiveShadow ) ? cascadeShadow : 1.0;
		}
		#elif ( NUM_DIR_LIGHT_SHADOWS > 1 ) && ( UNROLLED_LOOP_INDEX == 1 )
		#else
		${FAR_LOOKUP}
		#endif`;

/** Patches three's lighting chunk; call once before any material compiles. */
export function installCascades(): void {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes('cascadeShadow')) return;
  if (!chunk.includes(FAR_LOOKUP)) throw new Error('cascades: three.js lights_fragment_begin has changed; the shadow lookup line was not found');
  THREE.ShaderChunk.lights_fragment_begin = chunk.replace(FAR_LOOKUP, CASCADED);
}

/** The near cascade's light: black, casting shadows only. */
export function nearCascadeLight(mapSize: number, reach: number): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight('#000000', 0);
  // (No map on a tier without the near cascade: the light then casts nothing and the shaders see one shadow light.)
  light.castShadow = mapSize > 0;
  light.shadow.mapSize.set(mapSize || 1024, mapSize || 1024);
  // (A slab 80 m either side of the target along the sun, as the far cascade's is 220: the light stands 400 m off.)
  Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 320, far: 480 });
  light.shadow.bias = -0.0003;
  light.shadow.normalBias = 0.04;
  light.shadow.radius = 2;
  return light;
}
