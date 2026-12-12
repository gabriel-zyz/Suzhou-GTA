import * as T from 'three';
import type { Parts } from './model';
import { beltSpeed } from './path';

const steel = new T.MeshStandardMaterial({ color: 0x97a0a7, roughness: 0.24, metalness: 0.81 });
const black = new T.MeshStandardMaterial({ color: 0x191b1b, roughness: 0.52 });
const glass = new T.MeshPhysicalMaterial({
  color: 0x87a4a7,
  transparent: true,
  opacity: 0.33,
  roughness: 0.13,
  depthWrite: false,
});
const lamps = new T.MeshBasicMaterial({ color: new T.Color(2.45, 2.6, 2.75) });
const status = new T.MeshBasicMaterial({ color: 0x32ff96 });
const slope = -Math.atan(0.5);
const riser = new T.BoxGeometry(0.99, 0.195, 0.331);
const clock = { value: 0 };
const step = new T.MeshStandardMaterial({ color: 0x889094, roughness: 0.43, metalness: 0.52 });
step.onBeforeCompile = (shader) => {
  shader.uniforms.stepOffset = clock;
  shader.vertexShader =
    'uniform float stepOffset;varying vec3 tread;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
 #include <begin_vertex>
 tread=position;
 float distance=instanceMatrix[3].z+stepOffset;
 transformed.z+=stepOffset;
 transformed.y+=clamp(distance*.5+.084,0.,6.);
 `,
    );
  shader.fragmentShader =
    'varying vec3 tread;\n' +
    shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
 #include <color_fragment>
 float line=abs(fract(tread.x*86.)-.5);
 diffuseColor.rgb*=mix(.29,1.,smoothstep(.06,.27,line+fwidth(tread.x)*17.));
 if(abs(tread.x)>.474||(tread.z<-.139&&tread.y>.084))diffuseColor.rgb=vec3(.91,.53,.012);
 else if(tread.y<.084)diffuseColor.rgb*=.54;
 `,
    );
};
const downClock = { value: 0 };
const descending = step.clone();
descending.onBeforeCompile = (shader, renderer) => {
  step.onBeforeCompile(shader, renderer);
  shader.uniforms.stepOffset = downClock;
};
descending.customProgramCacheKey = () => step.customProgramCacheKey();
export function escalatorTime(t: number) {
  clock.value = (t * beltSpeed) % (1 / 3);
  downClock.value = -clock.value;
}
export function escalator(g: T.Group, p: Parts, down = false) {
  // All stair flights are built facing +Z. The upper tread folds into the landing
  // as a new tread emerges from the lower comb plate, one pitch per cycle.
  const steps = new T.InstancedMesh(riser, down ? descending : step, 38),
    matrix = new T.Matrix4();
  for (let i = -1; i <= 36; i++) steps.setMatrixAt(i + 1, matrix.makeTranslation(0.855, -0.093, (i + 0.5) / 3));
  steps.boundingSphere = new T.Sphere(new T.Vector3(0.85, 3, 6), 7.7);
  g.add(steps);
  for (const x of [0.307, 1.4]) {
    p.add(steel, x, 3.12, 6, 0.109, 0.34, Math.sqrt(180), slope);
    p.add(glass, x, 3.56, 6, 0.044, 0.86, Math.sqrt(180), slope);
    p.add(black, x, 4.01, 6, 0.108, 0.089, Math.sqrt(180), slope);
    p.add(lamps, x, 3.275, 6, 0.116, 0.023, Math.sqrt(180), slope);
    for (const z of [0, 12]) {
      p.add(steel, x, z * 0.5 + 0.49, z, 0.115, 0.98, 0.142);
      p.add(status, x, z * 0.5 + 0.79, z - 0.078, 0.079, 0.039, 0.021);
    }
  }
  for (const z of [-0.35, 12.35]) p.add(steel, 0.853, z > 0 ? 6.019 : 0.019, z, 1.12, 0.029, 0.71);
}
