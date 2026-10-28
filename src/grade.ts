import * as THREE from 'three';

// The San Andreas look's last touch (docs/art-style.html, step 1): the scene is drawn into an
// off-screen buffer and copied to the screen through one full-screen pass that warms it a little,
// takes some saturation out, lifts the shadows and lets the brightest things glow softly, like an
// old game on a television. `amount` blends between the plain picture (0) and the full grade (1).

const fragmentShader = `
  uniform sampler2D tDiffuse; uniform vec2 texel; uniform float amount; uniform vec2 drawn;
  varying vec2 vUv;
  // The scene fills the corner \`drawn\` of the buffer (resolution.ts): read only from there.
  vec3 tap(vec2 uv) { return texture2D(tDiffuse, clamp(uv, texel, drawn - texel)).rgb; }
  void main() {
    vec2 at = vUv * drawn;
    vec3 c = tap(at);
    vec3 glow = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      // Seven screen pixels whatever share of the buffer the scene was drawn at.
      vec2 o = vec2(cos(a), sin(a)) * texel * 7.0 * drawn;
      glow += max(tap(at + o) - 0.62, 0.0) + max(tap(at + o * 2.2) - 0.62, 0.0);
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

  constructor(amount: number, samples = 4) {
    this.target = new THREE.WebGLRenderTarget(1, 1, { samples, type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: true });
    this.material = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.target.texture }, texel: { value: new THREE.Vector2(1, 1) }, amount: { value: amount }, drawn: { value: new THREE.Vector2(1, 1) } },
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

  /** Multisampling (0 = none; the picture tier, quality.ts): the buffer made again. */
  setSamples(samples: number): void {
    if (this.target.samples === samples) return;
    this.target.samples = samples;
    this.target.dispose();
  }

  /** In drawing-buffer pixels. */
  setSize(width: number, height: number): void {
    this.target.setSize(width, height);
    (this.material.uniforms.texel.value as THREE.Vector2).set(1 / width, 1 / height);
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

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const w = Math.max(1, Math.round(this.target.width * this.scale)), h = Math.max(1, Math.round(this.target.height * this.scale));
    this.target.viewport.set(0, 0, w, h);
    this.target.scissor.set(0, 0, w, h);
    this.target.scissorTest = this.scale < 1;
    (this.material.uniforms.drawn.value as THREE.Vector2).set(w / this.target.width, h / this.target.height);
    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.camera);
  }
}
