import * as T from 'three';
import { matchViewport, openingShader, StreetOpening } from './opening';

// Keep the car and platform reflections linear until the shared city colour grade.
function target(depth = false) {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    generateMipmaps: !depth,
    minFilter: depth ? T.LinearFilter : T.LinearMipmapLinearFilter,
    samples: depth ? 2 : 0,
    depthTexture: depth ? new T.DepthTexture(1, 1) : null,
  });
}

// Hide what a mirror pass need not draw without hiding a light: a pass with fewer lights needs its own
// shader programs, compiled on the spot (B256). The largest light-free subtrees of each root.
function lightless(roots: T.Object3D[]) {
  const out: T.Object3D[] = [];
  const lit = (o: T.Object3D): boolean => o instanceof T.Light || o.children.some(lit);
  const walk = (o: T.Object3D) => {
    if (!lit(o)) out.push(o);
    else for (const c of o.children) walk(c);
  };
  roots.forEach(walk);
  return out;
}
function hide(roots: T.Object3D[], when: boolean) {
  const parts = when ? lightless(roots).filter((o) => o.visible) : [];
  for (const o of parts) o.visible = false;
  return () => {
    for (const o of parts) o.visible = true;
  };
}

export class Optics {
  speed = 0;
  private color = target(true);
  private floor = target();
  private pane = target();
  private left = target();
  private direction = new T.Vector3();
  private paneFlip = new T.Matrix4().makeScale(1, 1, -1);
  private paneUniforms = {
    source: { value: this.pane.texture },
    leftSide: { value: this.left.texture },
    screen: { value: new T.Vector2() },
    plane: { value: 1.61 },
  };
  /** The track level: hidden for a hall floor's mirror pass, which clips everything below that floor. */
  below?: T.Object3D;
  /** The cars' seats, poles and straps: too small to read in a reflection, so not drawn in one. */
  insides: T.Object3D[] = [];
  /** This face's trains: beyond the screen doors' glass, so clipped from its mirror pass. */
  nearTrains: T.Object3D[] = [];
  readonly windows = new T.ShaderMaterial({
    uniforms: this.paneUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 point; varying vec2 paneUv;
    void main(){
      vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
      paneUv=uv;point=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;
    }`,
    fragmentShader: `varying vec3 point; varying vec2 paneUv; uniform sampler2D wear;
    uniform sampler2D source,leftSide;
    uniform vec2 screen;
    uniform float plane;
    void main(){
      vec2 uv=gl_FragCoord.xy/screen;
      float a=abs(normalize(cameraPosition-point).z);
      bool other=plane<1.5 && point.z<0.;
      float facing=1.-smoothstep(.055,.14,abs(point.z-(other?-1.41:plane)));
      float weight=.11+.53*pow(1.-a,3.);
      vec2 st=vec2(1.-uv.x,uv.y);
      vec3 r=other?textureLod(leftSide,st,.62).rgb:textureLod(source,st,.62).rgb;
      float dirt=texture2D(wear,paneUv).b;
      float alpha=.228+.044*dirt+weight*facing;
      r=mix(r,vec3(.19,.21,.22),.14*dirt*dirt);
      gl_FragColor=vec4((r*weight*facing+vec3(.004,.012,.013))/alpha,alpha);
    }`,
  });
  private reflectionFrame = 0;
  private previousView = new T.Quaternion();
  private previousEye = new T.Vector3();
  private previousMirrors = 0;
  private previousPlane = 0;
  private previousFloor = 0;
  private previousFov = 0;
  private mirror = new T.PerspectiveCamera();
  private flip = new T.Matrix4().makeScale(1, -1, 1);
  private right = new T.Matrix4().makeScale(-1, 1, 1);
  private size = new T.Vector2();
  private pass = new T.Scene();
  private ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly street = new StreetOpening();
  private uniforms = {
    ...this.street.uniforms,
    image: { value: this.color.texture },
    drawn: { value: new T.Vector2(1, 1) },
    depthTex: { value: this.color.depthTexture },
    floorHeight: { value: 0 },
    reflection: { value: this.floor.texture },
    invProjection: { value: new T.Matrix4() },
    world: { value: new T.Matrix4() },
    exposureDisplacement: { value: new T.Vector4() },
  };
  constructor() {
    const mat = new T.ShaderMaterial({
      uniforms: this.uniforms,
      depthWrite: true,
      depthFunc: T.AlwaysDepth,
      vertexShader: `varying vec2 vUv;
        void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
      uniform sampler2D image,depthTex,reflection;
      uniform mat4 invProjection,world;
      uniform vec2 drawn;
      uniform float floorHeight;
      uniform vec4 exposureDisplacement;
      varying vec2 vUv;
      vec3 viewAt(vec2 uv) {
        vec4 p=invProjection*vec4(2.*uv-1.,texture2D(depthTex,uv*drawn).r*2.-1.,1.);
        return p.xyz/p.w;
      }
      float rand(vec2 p) {return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
      ${openingShader}
      void main(){
        vec3 p=viewAt(vUv);
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float grain=rand(gl_FragCoord.xy);
        vec3 wp=(world*vec4(p,1.)).xyz;
        vec3 c=texture2D(image,vUv*drawn).rgb;
        // Only integrate the moving scene beyond the windows during the exposure.
        // Reject taps that fall on the interior side of the door and window frames.
        if(abs(wp.z)>1.53 && dot(exposureDisplacement,exposureDisplacement)>.00001) {
          vec4 clip=vec4((vUv*2.-1.)*(-p.z),0.,-p.z)+exposureDisplacement;
          vec2 velocity=.5*(clip.xy/clip.w+1.)-vUv;
          float total=1.;
          for(int i=0;i<10;i++){
            vec2 q=vUv+velocity*((float(i)+grain)*.1-.5);
            vec3 other=(world*vec4(viewAt(q),1.)).xyz;
            float valid=step(1.53,abs(other.z));
            c+=textureLod(image,q*drawn,0.).rgb*valid;
            total+=valid;
          }
          c/=total;
        }
        if(abs(wp.y-floorHeight)<.009 && abs((mat3(world)*n).y)>.94) {
          float platform=step(1.51,wp.z);
          float f=1.-abs(dot(normalize(p),n));
          vec2 q=vec2(1.-vUv.x,vUv.y);
          float blur=floorHeight>0.?2.02:mix(3.6,1.35,platform);
          vec3 refl=textureLod(reflection,q,blur).rgb;
          float amount=mix(.047,.082,platform)+.235*pow(f,4.);
          c=mix(c,refl,amount);
        }
        float z=-p.z;
        if(opening.x>0.) joinStreet(c,z,wp);
        gl_FragDepth=clamp(finalDepth.x+finalDepth.y/max(.001,z),0.,1.);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
    });
    this.pass.add(new T.Mesh(new T.PlaneGeometry(2, 2), mat));
  }

  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, lens = camera, landing = false) {
    renderer.getDrawingBufferSize(this.size);
    const w = Math.min(1920, this.size.x),
      h = Math.round((w * this.size.y) / this.size.x);
    const resized = w !== this.color.width || h !== this.color.height;
    this.left.setSize(Math.round(w * 0.32), Math.round(h * 0.32));
    this.pane.setSize(Math.round(w * 0.36), Math.round(h * 0.36));
    this.color.setSize(w, h);
    // Thinner than half size, the ceiling strips break into dashes on the floor (B257 blind look).
    this.floor.setSize(Math.round(w * 0.5), Math.round(h * 0.5));
    const proj = lens.projectionMatrix.elements;
    this.uniforms.finalDepth.value.set(0.5 - proj[10] * 0.5, proj[14] * 0.5);
    camera.updateMatrixWorld();
    this.uniforms.invProjection.value.copy(camera.projectionMatrixInverse);
    this.uniforms.world.value.copy(camera.matrixWorld);
    this.uniforms.exposureDisplacement.value
      .set(-this.speed / 95, 0, 0, 0)
      .applyMatrix4(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix);
    const m = this.mirror;
    m.matrixAutoUpdate = false;
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    // Clip below the floor, including the rails and underframes, only on the mirrored pass.
    const previous = renderer.clippingPlanes,
      output = renderer.getRenderTarget();
    matchViewport(this.color, output, this.uniforms.drawn.value);
    // The screen doors and the near car window are parallel to the Z plane.
    // Hide glass during its own reflection pass to avoid sampling a bound framebuffer.
    const z = camera.position.z;
    const floorHeight = 6 * Math.max(0, Math.min(3, Math.floor((camera.position.y + 1.2) / 6)));
    this.uniforms.floorHeight.value = landing ? -1000 : floorHeight;
    this.flip.elements[13] = 2 * floorHeight;
    const facing = camera.getWorldDirection(this.direction).z;
    const plane = z > 1.51 ? 1.61 : 1.41;
    this.paneUniforms.screen.value.set(this.color.viewport.z, this.color.viewport.w);
    this.paneUniforms.plane.value = plane;
    const sign = Math.sign(z - plane);
    this.paneFlip.elements[14] = plane * 2;
    this.windows.visible = false;
    const insides = hide(this.insides, true);
    let below = () => {};
    try {
      // The screen doors' glass is only on the platform: none of it is seen from the hall above (B256).
      const platform = floorHeight === 0;
      // The main pass refreshes the shadow map once. A second update
      // from the first mirror draws all the same casters.
      renderer.shadowMap.needsUpdate = false;
      const pane = !landing && platform && z < 16 && (z > 1.51 ? facing < 0.86 : facing > -0.86);
      const left = !landing && platform && z <= 1.51 && facing < 0.86;
      const mirrors = (pane ? 1 : 0) | (left ? 2 : 0) | (landing ? 0 : 4);
      // Stagger the blurred floor and glass when the lens is steady. On
      // any cut, resize, level or side change, refresh both immediately.
      const refresh =
        resized ||
        mirrors !== this.previousMirrors ||
        plane !== this.previousPlane ||
        floorHeight !== this.previousFloor ||
        Math.abs(camera.fov - this.previousFov) > 0.5 ||
        camera.position.distanceToSquared(this.previousEye) > 0.01 ||
        Math.abs(camera.quaternion.dot(this.previousView)) < 0.99995;
      this.previousEye.copy(camera.position);
      this.previousView.copy(camera.quaternion);
      this.previousMirrors = mirrors;
      this.previousPlane = plane;
      this.previousFloor = floorHeight;
      this.previousFov = camera.fov;
      const glass = (this.reflectionFrame++ & 1) === 0;
      if (pane && (refresh || glass)) {
        renderer.clippingPlanes = [new T.Plane(new T.Vector3(0, 0, sign), -sign * plane - 0.09)];
        m.matrix.copy(this.paneFlip).multiply(camera.matrixWorld).multiply(this.right);
        m.matrixWorldNeedsUpdate = true;
        renderer.setRenderTarget(this.pane);
        const restore = hide(this.nearTrains, z > 1.51);
        try {
          renderer.render(scene, m);
        } finally {
          restore();
        }
      }
      if (left && (refresh || glass)) {
        this.paneFlip.elements[14] = -2.82;
        renderer.clippingPlanes = [new T.Plane(new T.Vector3(0, 0, 1), 1.32)];
        m.matrix.copy(this.paneFlip).multiply(camera.matrixWorld).multiply(this.right);
        m.matrixWorldNeedsUpdate = true;
        renderer.setRenderTarget(this.left);
        renderer.render(scene, m);
      }
      if (!landing && (refresh || !glass)) {
        // Everything below a hall floor is clipped from its mirror anyway: skip drawing it.
        if (this.below && !platform) below = hide([this.below], true);
        renderer.clippingPlanes = [new T.Plane(new T.Vector3(0, 1, 0), -floorHeight - 0.025)];
        m.matrix.copy(this.flip).multiply(camera.matrixWorld).multiply(this.right);
        m.matrixWorldNeedsUpdate = true;
        renderer.setRenderTarget(this.floor);
        renderer.render(scene, m);
      }
    } finally {
      this.windows.visible = true;
      below();
      insides();
      renderer.clippingPlanes = previous;
      renderer.setRenderTarget(output);
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(this.color);
    renderer.render(scene, camera);
    renderer.setRenderTarget(output);
    renderer.render(this.pass, this.ortho);
  }
}
