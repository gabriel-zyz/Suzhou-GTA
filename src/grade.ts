import * as THREE from 'three';

// The San Andreas look's last touch (docs/art-style.html, step 1): the scene is drawn into an
// off-screen buffer and copied to the screen through one full-screen pass that warms it a little,
// takes some saturation out, lifts the shadows and lets the brightest things glow softly, like an
// old game on a television. `amount` blends between the plain picture (0) and the full grade (1).

const fragmentShader = `
  uniform sampler2D tDiffuse; uniform vec2 texel; uniform float amount;
  varying vec2 vUv;
  vec3 tap(vec2 uv) { return texture2D(tDiffuse, clamp(uv, texel, 1.0 - texel)).rgb; }
  void main() {
    vec3 c = tap(vUv);
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      vec2 o = vec2(cos(a), sin(a)) * texel * 7.0;
      glow += max(tap(vUv + o) - 0.62, 0.0) + max(tap(vUv + o * 2.2) - 0.62, 0.0);
    }
    glow /= 16.0;
    vec3 g = c + glow * 0.55;
    float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
    g = mix(vec3(l), g, 0.88);
    g *= vec3(1.05, 1.0, 0.9);
    g = g * 0.95 + vec3(0.006, 0.0055, 0.0065);
    gl_FragColor = vec4(mix(c, g, amount), 1.0);
    #include <colorspace_fragment>
  }`;

export class ColourGrade {
  /** The scene is drawn here (with a stencil buffer: the canals cut the ground with it). */
  readonly target: THREE.WebGLRenderTarget;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(amount: number) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true });
    this.material = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.target.texture }, texel: { value: new THREE.Vector2(1, 1) }, amount: { value: amount } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
  }

  get amount(): number { return this.material.uniforms.amount.value as number; }
  set amount(v: number) { this.material.uniforms.amount.value = THREE.MathUtils.clamp(v, 0, 1); }

  /** In drawing-buffer pixels. */
  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    (this.material.uniforms.texel.value as THREE.Vector2).set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }
}
